import { CheckCircle2, Cloud, KeyRound, ShieldAlert, XCircle } from 'lucide-react';
import { useState } from 'react';
import { useAi } from '../../app/ai';
import { useApp } from '../../app/context';
import { CLAUDE_MODELS, cloudHost, type CloudEffort, type CloudKind } from '../../core/ai/cloud';
import { Button, Field, Spinner } from '../../ui/components';

/** Settings for cloud mode: which provider, which model, and the key. */
export function CloudSetup() {
  const { platform, reportError, notify } = useApp();
  const { settings, updateSettings, cloudKey, saveCloudKey, removeCloudKey, testCloud } = useAi();
  const [key, setKey] = useState('');
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const cloud = settings.cloud;
  const set = (patch: Partial<typeof cloud>) => {
    setResult(null);
    updateSettings({ cloud: { ...cloud, ...patch } });
  };
  const host = cloudHost(cloud);
  const claudeHere = cloud.kind !== 'anthropic' || platform.cloud.keychain;

  const save = async () => {
    try {
      await saveCloudKey(key);
      setKey('');
      setResult(null);
      notify('success', platform.cloud.keychain ? "The key is saved in this computer's keychain." : 'The key is kept until this page is closed.');
    } catch (e) {
      reportError('cloud', e, 'The key could not be saved.');
    }
  };

  return (
    <div className="ai-setup cloud-setup" data-testid="cloud-setup">
      <div className="notice notice-warning cloud-warning">
        <ShieldAlert size={18} />
        <span>
          In cloud mode, the passages you ask the AI to work on are sent over the internet to the provider you choose. They leave this computer. You are asked before any book is sent for the first time, and a book can be locked so that it never is.
          Nothing is sent while you only read, edit by hand, or use the quick check.
        </span>
      </div>

      <div className="setup-block">
        <h3><Cloud size={16} /> Provider</h3>
        <div className="segmented" role="group" aria-label="Cloud provider">
          {([['anthropic', 'Claude (Anthropic)'], ['openai', 'Another service (OpenAI-compatible)']] as [CloudKind, string][]).map(([value, label]) => (
            <button key={value} type="button" className={cloud.kind === value ? 'is-active' : ''} onClick={() => set({ kind: value, model: value === 'anthropic' ? 'claude-opus-5-5' : '' })} data-testid={`cloud-kind-${value}`}>
              {label}
            </button>
          ))}
        </div>
        {cloud.kind === 'anthropic' ? (
          <>
            <Field label="Model" hint={CLAUDE_MODELS.find((m) => m.id === cloud.model)?.note ?? 'A model name exactly as Anthropic gives it.'}>
              <input value={cloud.model} list="claude-models" onChange={(e) => set({ model: e.target.value.trim() })} aria-label="Cloud model" />
              <datalist id="claude-models">{CLAUDE_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</datalist>
            </Field>
            <Field label="Effort" hint="How long Claude thinks before it answers. Higher is slower and costs more. Medium suits editing.">
              <div className="segmented" role="group" aria-label="Effort">
                {(['low', 'medium', 'high'] as CloudEffort[]).map((effort) => (
                  <button key={effort} type="button" className={cloud.effort === effort ? 'is-active' : ''} onClick={() => set({ effort })}>{effort.charAt(0).toUpperCase() + effort.slice(1)}</button>
                ))}
              </div>
            </Field>
            <p className="fine-print">
              Requests go to api.anthropic.com and are billed to your Anthropic account. If a safety check declines a passage, Anthropic may pass it to another Claude model instead of failing it.
            </p>
            {!claudeHere && <p className="notice notice-info">Claude is available in the desktop app, where the key is kept in the keychain of the computer. This browser preview can only reach OpenAI-compatible services.</p>}
          </>
        ) : (
          <>
            <Field label="Server address" hint="The address the service gives for its API, for example https://api.example.com/v1. It must start with https://.">
              <input value={cloud.baseUrl} onChange={(e) => set({ baseUrl: e.target.value.trim() })} placeholder="https://" aria-label="Cloud server address" />
            </Field>
            <Field label="Model" hint="The model name exactly as the service gives it.">
              <input value={cloud.model} onChange={(e) => set({ model: e.target.value.trim() })} aria-label="Cloud model" />
            </Field>
          </>
        )}
      </div>

      <div className="setup-block">
        <h3><KeyRound size={16} /> API key</h3>
        {cloudKey ? (
          <div className="row-start">
            <span className="flag-ok"><CheckCircle2 size={15} /> A key for {host || 'this provider'} is saved{platform.cloud.keychain ? " in this computer's keychain" : ' until this page is closed'}.</span>
            <Button size="sm" onClick={() => void removeCloudKey().catch((e) => reportError('cloud', e))} data-testid="cloud-key-remove">Remove the key</Button>
          </div>
        ) : (
          <p className="muted">No key is saved for {host || 'this provider'} yet.</p>
        )}
        <div className="path-row">
          <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder={cloudKey ? 'Paste a new key to replace the saved one' : 'Paste your API key'} aria-label="API key" autoComplete="off" spellCheck={false} />
          <Button variant="primary" disabled={key.trim().length < 8 || (cloud.kind === 'openai' && !cloud.baseUrl)} onClick={() => void save()} data-testid="cloud-key-save">Save the key</Button>
        </div>
        <p className="fine-print">
          {platform.cloud.keychain
            ? 'The key goes straight into the keychain of your operating system (Windows Credential Manager or the macOS Keychain). It is not written to the library folder, the backups or the logs, and it is never shown again.'
            : 'In this browser preview the key is only held in memory. The desktop app keeps it in the keychain of the computer.'}
        </p>
        <div className="row-start">
          <Button disabled={!cloudKey || testing || !cloud.model || !claudeHere} onClick={async () => { setTesting(true); setResult(await testCloud()); setTesting(false); }} data-testid="cloud-test">Test the connection</Button>
          {testing && <Spinner label="Asking for one word…" />}
          {result && (
            <span className={result.ok ? 'flag-ok' : 'flag'} data-testid="cloud-test-result" data-ok={result.ok}>
              {result.ok ? <CheckCircle2 size={15} /> : <XCircle size={15} />} {result.message}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
