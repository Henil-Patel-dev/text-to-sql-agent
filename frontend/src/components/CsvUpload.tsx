"use client";

import { useState, useCallback } from "react";
import { uploadCsv } from "@/lib/api";
import { DataSource, SchemaTable } from "@/lib/types";

interface Props {
  apiKey: string;
  onUploaded: (ds: DataSource) => void;
}

function parseSchemaXml(xml: string): SchemaTable[] {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xml, "text/xml");
  const tables: SchemaTable[] = [];
  for (const tbl of Array.from(doc.querySelectorAll("table"))) {
    const name = tbl.getAttribute("name") || "";
    const columns = Array.from(tbl.querySelectorAll("column")).map((col) => ({
      name: col.getAttribute("name") || "",
      data_type: col.getAttribute("data_type") || "",
    }));
    tables.push({ name, columns });
  }
  return tables;
}

export default function CsvUpload({ apiKey, onUploaded }: Props) {
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  const handleFiles = useCallback(
    async (files: FileList | File[]) => {
      const csvFiles = Array.from(files).filter((f) => f.name.endsWith(".csv"));
      if (!csvFiles.length) {
        setError("Please upload .csv files");
        return;
      }
      setError("");
      setUploading(true);
      try {
        const result = await uploadCsv(apiKey, csvFiles);
        const tables = parseSchemaXml(result.tables_schema_xml);
        onUploaded({
          type: "csv",
          tablesSchemaXml: result.tables_schema_xml,
          tables,
        });
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed");
      } finally {
        setUploading(false);
      }
    },
    [apiKey, onUploaded]
  );

  return (
    <div>
      <button
        type="button"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`w-full border border-dashed rounded-lg p-5 text-center transition-colors cursor-pointer ${
          dragging
            ? "border-accent bg-accent/5"
            : "border-border bg-background/60 hover:border-foreground/30"
        }`}
        onClick={() => {
          const input = document.createElement("input");
          input.type = "file";
          input.accept = ".csv";
          input.multiple = true;
          input.onchange = () => {
            if (input.files?.length) handleFiles(input.files);
          };
          input.click();
        }}
      >
        {uploading ? (
          <div className="flex items-center justify-center gap-2 text-muted text-sm">
            Uploading...
          </div>
        ) : (
          <p className="text-xs text-muted">
            Drop CSV files here or <span className="text-accent font-medium">browse</span>
          </p>
        )}
      </button>
      {error && (
        <p className="mt-2 text-xs text-red-700" role="alert">{error}</p>
      )}
    </div>
  );
}
