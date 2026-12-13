import { useState } from 'react';
import { limits } from '../../../../shared/review';
import { Dialog } from '../../components/layout/Dialog';

export function PasteDialog({
  onClose,
  onAdd,
}: {
  onClose: () => void;
  onAdd: (path: string, text: string) => boolean;
}) {
  const [error, setError] = useState('');
  return (
    <Dialog title="Paste source" onClose={onClose}>
      <form
        className="auth-form"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const name = String(data.get('filename')).trim();
          const source = String(data.get('source'));
          if (!name || !source.trim() || /[/\\:\x00-\x1f]/.test(name) || /^\.{1,2}$|[. ]$/.test(name)) {
            setError('Enter a valid file name and non-empty source.');
            return;
          }
          if (!onAdd(name, source)) {
            setError('The workspace or file size limit was reached.');
            return;
          }
          onClose();
        }}
      >
        <label>
          File name
          <input name="filename" defaultValue="snippet.ts" maxLength={240} required />
        </label>
        <label>
          Source code
          <textarea name="source" rows={10} maxLength={limits.fileBytes} required />
        </label>
        {error && (
          <p className="notice-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="button button-primary">
          Add to workspace
        </button>
      </form>
    </Dialog>
  );
}
