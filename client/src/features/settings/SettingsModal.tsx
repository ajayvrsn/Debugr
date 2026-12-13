import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { ReviewOptions } from '../../../../shared/review';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: ReviewOptions;
  onUpdate: (key: keyof ReviewOptions, value: boolean) => void;
  remember: boolean;
  onRemember: (enabled: boolean) => void;
  storageError: string;
}

const options = [
  {
    key: 'autoFix',
    label: 'Automatic diff preview',
    description: 'Prepare a diff for the first low-severity style fix after Analyze.',
  },
  {
    key: 'deepDebug',
    label: 'Deep debug',
    description: 'Trace execution paths and edge cases when you run Debug.',
  },
  {
    key: 'saveHistory',
    label: 'Save review history',
    description: 'Save summaries and findings for new reviews. Source files and patches stay out of history.',
  },
] as const;

export function SettingsModal({
  isOpen,
  onClose,
  settings,
  onUpdate,
  remember,
  onRemember,
  storageError,
}: SettingsModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    if (isOpen && !dialog.current?.open) dialog.current?.showModal();
    if (!isOpen && dialog.current?.open) dialog.current.close();
  }, [isOpen]);

  const dismiss = () => dialog.current?.close();

  return (
    <dialog
      className="settings-dialog"
      ref={dialog}
      aria-labelledby="settings-title"
      onClose={() => {
        if (isOpen) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss();
      }}
    >
      <div className="settings-content">
        <div className="settings-heading">
          <h2 id="settings-title">Settings</h2>
          <button className="icon-button" onClick={dismiss} aria-label="Close settings">
            <X size={17} />
          </button>
        </div>
        {options.map(({ key, label, description }) => (
          <div className="settings-row" key={key}>
            <div>
              <p id={`${key}-label`}>{label}</p>
              <p className="setting-description" id={`${key}-description`}>
                {description}
              </p>
            </div>
            <button
              className="switch"
              role="switch"
              aria-labelledby={`${key}-label`}
              aria-describedby={`${key}-description`}
              aria-checked={settings[key]}
              onClick={() => onUpdate(key, !settings[key])}
            />
          </div>
        ))}
        <div className="settings-row">
          <div>
            <p id="remember-label">Remember workspace on this device</p>
            <p id="remember-description" className="setting-description">
              Keeps source files in this browser. Saved files expire after seven days of inactivity.
            </p>
          </div>
          <button
            className="switch"
            role="switch"
            aria-labelledby="remember-label"
            aria-describedby="remember-description"
            aria-checked={remember}
            onClick={() => onRemember(!remember)}
          />
        </div>
        {storageError && (
          <p className="notice-error" role="alert">
            {storageError}
          </p>
        )}
        <div className="settings-actions">
          <button className="button button-primary" onClick={dismiss}>
            Done
          </button>
        </div>
      </div>
    </dialog>
  );
}
