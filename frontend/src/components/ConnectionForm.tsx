"use client";

import { useState } from "react";
import { createConnection } from "@/lib/api";
import { DataSource, SchemaTable } from "@/lib/types";

interface Props {
  apiKey: string;
  onConnected: (ds: DataSource) => void;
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

export default function ConnectionForm({ apiKey, onConnected }: Props) {
  const [connType, setConnType] = useState<"postgres" | "mysql">("postgres");
  const [name, setName] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState(connType === "postgres" ? "5432" : "3306");
  const [database, setDatabase] = useState("");
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [schema, setSchema] = useState("public");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const result = await createConnection(apiKey, {
        name: name || `${connType} connection`,
        connector_type: connType,
        config: {
          host,
          port: parseInt(port, 10),
          database,
          user,
          password,
          ...(connType === "postgres" ? { schema_name: schema } : {}),
        },
      });
      const tables = result.schema_xml ? parseSchemaXml(result.schema_xml) : [];
      onConnected({
        type: "connection",
        connectionId: result.id,
        tables,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Connection failed");
    } finally {
      setLoading(false);
    }
  };

  const inputCls =
    "w-full px-3 py-2 rounded-lg bg-background border border-border text-sm text-foreground placeholder:text-[#8c8173] focus:outline-none focus:border-accent";

  return (
    <form onSubmit={handleSubmit} className="space-y-3">
      <div>
        <label htmlFor="conn-type" className="block text-xs text-muted mb-1">Type</label>
        <select
          id="conn-type"
          value={connType}
          onChange={(e) => {
            const t = e.target.value as "postgres" | "mysql";
            setConnType(t);
            setPort(t === "postgres" ? "5432" : "3306");
          }}
          className={inputCls}
        >
          <option value="postgres">PostgreSQL</option>
          <option value="mysql">MySQL</option>
        </select>
      </div>

      <div>
        <label htmlFor="conn-name" className="block text-xs text-muted mb-1">Name (optional)</label>
        <input id="conn-name" className={inputCls} value={name} onChange={(e) => setName(e.target.value)} placeholder="Analytics DB" />
      </div>

      <div className="grid grid-cols-3 gap-2">
        <div className="col-span-2">
          <label htmlFor="conn-host" className="block text-xs text-muted mb-1">Host</label>
          <input id="conn-host" className={inputCls} value={host} onChange={(e) => setHost(e.target.value)} placeholder="localhost" required />
        </div>
        <div>
          <label htmlFor="conn-port" className="block text-xs text-muted mb-1">Port</label>
          <input id="conn-port" className={inputCls} value={port} onChange={(e) => setPort(e.target.value)} required />
        </div>
      </div>

      <div>
        <label htmlFor="conn-db" className="block text-xs text-muted mb-1">Database</label>
        <input id="conn-db" className={inputCls} value={database} onChange={(e) => setDatabase(e.target.value)} placeholder="analytics" required />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div>
          <label htmlFor="conn-user" className="block text-xs text-muted mb-1">User</label>
          <input id="conn-user" className={inputCls} value={user} onChange={(e) => setUser(e.target.value)} placeholder="readonly" required />
        </div>
        <div>
          <label htmlFor="conn-pass" className="block text-xs text-muted mb-1">Password</label>
          <input id="conn-pass" className={inputCls} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
      </div>

      {connType === "postgres" && (
        <div>
          <label htmlFor="conn-schema" className="block text-xs text-muted mb-1">Schema</label>
          <input id="conn-schema" className={inputCls} value={schema} onChange={(e) => setSchema(e.target.value)} placeholder="public" />
        </div>
      )}

      {error && <p className="text-xs text-red-400">{error}</p>}

      <button
        type="submit"
        disabled={loading}
        className="w-full py-2 rounded-lg bg-accent text-white text-sm font-medium hover:bg-accent/90 disabled:opacity-50 transition-colors"
      >
        {loading ? "Connecting..." : "Connect"}
      </button>
    </form>
  );
}
