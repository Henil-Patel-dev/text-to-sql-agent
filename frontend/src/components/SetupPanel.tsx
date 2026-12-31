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
    `flex-1 py-2 text-xs font-medium rounded-md transition-colors ${
      tab === t
        ? "bg-background text-foreground shadow-sm"
        : "text-muted hover:text-foreground"
    }`;

  return (
    <div className="p-4 space-y-5">
      {/* API Key */}
      <section>
        <label className="block text-xs text-muted font-medium uppercase tracking-wider mb-2">
          API Key
        </label>
        <ApiKeyInput apiKey={apiKey} onChange={onApiKeyChange} />
      </section>

      {/* Data Source */}
      {apiKey && (
        <section>
          <label className="block text-xs text-muted font-medium uppercase tracking-wider mb-2">
            Data Source
          </label>

          {dataSource ? (
            <div>
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm text-zinc-300">
                  {dataSource.type === "csv" ? "DuckDB dataset active" : "Database connected"}
                </span>
                <button
                  type="button"
                  onClick={handleReset}
                  className="text-xs text-muted hover:text-red-400 transition-colors duration-150"
                >
                  Disconnect
                </button>
              </div>
              <SchemaViewer tables={dataSource.tables} />
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void loadSample()}
                disabled={loadingSample}
                className="w-full mb-3 px-3 py-2 rounded-lg border border-accent/40 bg-accent/10 text-xs font-medium text-accent hover:bg-accent/20 transition-colors disabled:opacity-50"
              >
                {loadingSample ? "Loading sample schema..." : "Load Sample Logistics Dataset"}
              </button>

              <div className="flex gap-1 p-1 bg-background border border-border rounded-lg mb-3">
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
