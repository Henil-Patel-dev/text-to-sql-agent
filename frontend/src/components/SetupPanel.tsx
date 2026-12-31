"use client";

import { useEffect, useState } from "react";
import { DataSource, SchemaTable } from "@/lib/types";
import { fetchSampleDataset } from "@/lib/api";
import ApiKeyInput from "./ApiKeyInput";
import CsvUpload from "./CsvUpload";
import ConnectionForm from "./ConnectionForm";
import SchemaViewer from "./SchemaViewer";

interface Props {
  apiKey: string;
  onApiKeyChange: (key: string) => void;
  onDataSourceReady: (ds: DataSource | null) => void;
}

type Tab = "csv" | "database";

function parseSchemaXml(xml: string): SchemaTable[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, "text/xml");
  return Array.from(doc.querySelectorAll("table")).map((tbl) => ({
    name: tbl.getAttribute("name") || "",
    columns: Array.from(tbl.querySelectorAll("column")).map((col) => ({
      name: col.getAttribute("name") || "",
      data_type: col.getAttribute("data_type") || "",
    })),
  }));
}

export default function SetupPanel({
  apiKey,
  onApiKeyChange,
  onDataSourceReady,
}: Props) {
  const [tab, setTab] = useState<Tab>("csv");
  const [dataSource, setDataSource] = useState<DataSource | null>(null);
  const [loadingSample, setLoadingSample] = useState(false);
  const [editingKey, setEditingKey] = useState(!apiKey);

  const handleDataSource = (ds: DataSource) => {
    setDataSource(ds);
    onDataSourceReady(ds);
  };

  const loadSample = async () => {
    if (!apiKey) return;
    setLoadingSample(true);
    try {
      const res = await fetchSampleDataset(apiKey);
      const tables = parseSchemaXml(res.tables_schema_xml);
      if (tables.length > 0) {
        handleDataSource({
          type: "csv",
          tablesSchemaXml: res.tables_schema_xml,
          tables,
        });
      }
    } catch {
      // ignore if backend unreachable
    } finally {
      setLoadingSample(false);
    }
  };

  useEffect(() => {
    if (apiKey && !dataSource) {
      void loadSample();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey]);

  const handleReset = () => {
    setDataSource(null);
    onDataSourceReady(null);
  };

  const tabCls = (t: Tab) =>
    `flex-1 py-1.5 text-xs font-medium rounded-md transition-colors duration-150 ${
      tab === t
        ? "bg-card text-foreground border border-border"
        : "text-muted hover:text-foreground"
    }`;

  return (
    <div className="p-4 space-y-5">
      {/* API key */}
      <section>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-muted">API key</span>
          {apiKey && !editingKey && (
            <button
              type="button"
              onClick={() => setEditingKey(true)}
              className="text-xs text-muted hover:text-foreground transition-colors duration-150"
            >
              Edit
            </button>
          )}
        </div>
        {apiKey && !editingKey ? (
          <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#efe9df]/70 border border-border text-xs text-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-700 shrink-0" aria-hidden="true" />
            <span className="truncate font-mono">{apiKey.slice(0, 10)}••••</span>
            <span className="ml-auto text-[11px] text-muted">Active</span>
          </div>
        ) : (
          <ApiKeyInput
            apiKey={apiKey}
            onChange={(k) => {
              onApiKeyChange(k);
              setEditingKey(false);
            }}
          />
        )}
      </section>

      {/* Data source */}
      {apiKey && (
        <section>
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-medium text-muted">Data source</span>
            {dataSource && (
              <button
                type="button"
                onClick={handleReset}
                className="text-xs text-muted hover:text-red-400 transition-colors duration-150"
              >
                Disconnect
              </button>
            )}
          </div>

          {dataSource ? (
            <div>
              <div className="mb-3 rounded-lg border border-border bg-[#efe9df]/70 px-3 py-2 text-xs text-foreground">
                {dataSource.type === "csv" ? "DuckDB in-memory dataset" : "External database connected"}
              </div>
              <SchemaViewer tables={dataSource.tables} />
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void loadSample()}
                disabled={loadingSample}
                className="w-full mb-3 px-3 py-2 rounded-lg border border-accent/35 bg-accent/10 text-xs font-medium text-[#9a3412] hover:bg-accent/15 transition-colors duration-150 disabled:opacity-50"
              >
                {loadingSample ? "Loading sample schema..." : "Load sample logistics dataset"}
              </button>

              <div className="flex gap-1 p-1 bg-[#efe9df]/70 border border-border rounded-lg mb-3">
                <button type="button" className={tabCls("csv")} onClick={() => setTab("csv")}>
                  Upload CSV
                </button>
                <button type="button" className={tabCls("database")} onClick={() => setTab("database")}>
                  Connect DB
                </button>
              </div>

              {tab === "csv" ? (
                <CsvUpload apiKey={apiKey} onUploaded={handleDataSource} />
              ) : (
                <ConnectionForm apiKey={apiKey} onConnected={handleDataSource} />
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
