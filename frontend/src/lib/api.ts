const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/v1/api";

export function getChatStreamUrl(userId: string, threadId: string): string {
  return `${API_BASE}/stream/${userId}/${threadId}`;
}

export async function uploadCsv(
  apiKey: string,
  files: File[]
): Promise<{ tables_schema_xml: string }> {
  const form = new FormData();
  for (const file of files) {
    form.append("files", file);
  }
  const res = await fetch(`${API_BASE}/data/upload`, {
    method: "POST",
    headers: { "X-API-Key": apiKey },
    body: form,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `CSV upload failed (${res.status})`);
  }
  return res.json();
}

export async function fetchSampleDataset(
  apiKey: string
): Promise<{ tables_schema_xml: string }> {
  const res = await fetch(`${API_BASE}/data/sample`, {
    headers: { "X-API-Key": apiKey },
  });
  if (!res.ok) {
    throw new Error(`Failed to load sample dataset (${res.status})`);
  }
  return res.json();
}

export async function createConnection(
  apiKey: string,
  payload: {
    name: string;
    connector_type: "postgres" | "mysql";
    config: Record<string, unknown>;
  }
): Promise<{ id: string; schema_xml?: string }> {
  const res = await fetch(`${API_BASE}/connections`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": apiKey,
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || `Connection failed (${res.status})`);
  }
  return res.json();
}
