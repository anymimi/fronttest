import React, { useState } from "react";
import { PrototypeEditor, type PrototypeDocument } from "@front-test/core";
import { SAMPLE_CAPTURE_PAYLOAD } from "../data/mockCloudService";

export interface EditorPageProps {
  tenantId: string;
  document: PrototypeDocument;
  onBack: () => void;
  onChangeDocument: (doc: PrototypeDocument) => void;
  onImportCapture: (rawJson: string) => Promise<PrototypeDocument>;
}

export function EditorPage({
  tenantId,
  document,
  onBack,
  onChangeDocument,
  onImportCapture,
}: EditorPageProps): React.ReactElement {
  const [showImport, setShowImport] = useState(false);
  const [captureJson, setCaptureJson] = useState(() =>
    JSON.stringify(SAMPLE_CAPTURE_PAYLOAD, null, 2),
  );
  const [importError, setImportError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const handleImport = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setImportError(null);
    setImporting(true);
    try {
      await onImportCapture(captureJson);
      setShowImport(false);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : "Failed to import capture.",
      );
    } finally {
      setImporting(false);
    }
  };

  return (
    <main
      data-testid="editor-page"
      data-tenant-id={tenantId}
      className="mx-auto max-w-6xl px-4 py-6 sm:px-6"
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            data-testid="editor-back-button"
            onClick={onBack}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
          >
            Back to Workspace
          </button>
          <div>
            <h1
              data-testid="editor-doc-title"
              className="text-lg font-bold text-slate-900"
            >
              {document.title}
            </h1>
            <p className="text-xs text-slate-600">
              Schema v{document.schemaVersion} · {document.nodes.length} nodes
            </p>
          </div>
        </div>

        <button
          type="button"
          data-testid="import-capture-toggle"
          aria-expanded={showImport}
          onClick={() => setShowImport((prev) => !prev)}
          className="rounded-lg border border-blue-700 bg-white px-3.5 py-1.5 text-sm font-semibold text-blue-700 hover:bg-blue-50"
        >
          {showImport ? "Close Capture Import" : "Import Extension Capture"}
        </button>
      </div>

      {showImport ? (
        <section
          aria-label="Extension capture import"
          className="mb-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
        >
          <form onSubmit={handleImport} className="space-y-3">
            <div>
              <label
                htmlFor="capture-json-input"
                className="block text-sm font-medium text-slate-800"
              >
                Extension Capture JSON Payload (validated by Zod &amp; sanitized
                into sandboxed iframe)
              </label>
              <textarea
                id="capture-json-input"
                data-testid="import-capture-textarea"
                rows={5}
                value={captureJson}
                onChange={(e) => setCaptureJson(e.target.value)}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-slate-50 p-2.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            {importError ? (
              <div
                role="alert"
                data-testid="import-capture-error"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                {importError}
              </div>
            ) : null}

            <div className="flex justify-end gap-2">
              <button
                type="submit"
                data-testid="import-capture-submit"
                disabled={importing}
                className="rounded-lg bg-blue-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {importing ? "Importing..." : "Validate & Import"}
              </button>
            </div>
          </form>
        </section>
      ) : null}

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <PrototypeEditor
          key={`${tenantId}:${document.id}`}
          initialDocument={document}
          onChange={onChangeDocument}
        />
      </div>
    </main>
  );
}
