import { useState } from "react";
import { Home, RotateCcw, Settings } from "lucide-react";

type HeaderProps = {
  status: "idle" | "validating" | "result" | "error";
  setStatus: (status: "idle" | "validating" | "result" | "error") => void;
  onRetry: () => void;
  apiBaseUrl: string;
  onSaveApiBaseUrl: (url: string) => Promise<void>;
};

const Header = ({
  status,
  setStatus,
  onRetry,
  apiBaseUrl,
  onSaveApiBaseUrl,
}: HeaderProps) => {
  const isValidating = status === "validating";
  const [showSettings, setShowSettings] = useState(false);
  const [draftUrl, setDraftUrl] = useState(apiBaseUrl);

  const handleOpenSettings = () => {
    setDraftUrl(apiBaseUrl);
    setShowSettings((prev) => !prev);
  };

  const handleSave = async () => {
    await onSaveApiBaseUrl(draftUrl);
    setShowSettings(false);
  };

  return (
    <div className="header-wrap">
      <div className="header">
        <p style={{ fontWeight: "600" }}>News Guard</p>

        <div className="header-actions">
          <div className="tooltip-wrap">
            <button
              disabled={isValidating}
              onClick={handleOpenSettings}
              aria-label="Backend URL settings"
              style={{
                color: showSettings ? "var(--status-success-alt)" : undefined,
              }}
            >
              <Settings size={14} />
            </button>
            <span className="tooltip">Backend URL</span>
          </div>

          <div className="tooltip-wrap">
            <button
              disabled={isValidating}
              onClick={() => {
                setShowSettings(false);
                setStatus("idle");
              }}
              aria-label="Home"
            >
              <Home size={14} />
            </button>
            <span className="tooltip">Home</span>
          </div>

          <div className="tooltip-wrap">
            <button
              disabled={isValidating}
              onClick={onRetry}
              style={{
                color: status === "error" ? "var(--status-danger)" : undefined,
              }}
              aria-label="Retry"
            >
              <RotateCcw size={14} />
            </button>
            <span className="tooltip">Retry validation</span>
          </div>
        </div>
      </div>

      {showSettings && (
        <div className="api-settings-panel">
          <label className="api-settings-label" htmlFor="ng-api-url">
            API Endpoint (Render or Local)
          </label>
          <input
            id="ng-api-url"
            className="api-settings-input"
            type="url"
            value={draftUrl}
            onChange={(e) => setDraftUrl(e.target.value)}
            placeholder="https://your-app.onrender.com/api"
          />
          <div className="api-settings-actions">
            <button
              type="button"
              className="api-settings-btn"
              onClick={() => setDraftUrl("http://127.0.0.1:8000/api")}
            >
              Local
            </button>
            <button
              type="button"
              className="api-settings-btn api-settings-btn--primary"
              onClick={handleSave}
            >
              Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Header;
