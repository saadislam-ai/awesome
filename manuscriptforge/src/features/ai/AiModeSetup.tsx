import { useAi } from '../../app/ai';
import { AiSetup } from './AiSetup';
import { CloudSetup } from './CloudSetup';

/** The one switch between local and cloud AI, with the settings of whichever is chosen. */
export function AiModeSetup() {
  const { settings, updateSettings } = useAi();
  return (
    <>
      <div className="mode-choice" role="radiogroup" aria-label="Where the AI runs" data-testid="ai-mode" data-mode={settings.mode}>
        <label className={`format-card ${settings.mode === 'local' ? 'is-active' : ''}`}>
          <input type="radio" name="ai-mode" checked={settings.mode === 'local'} onChange={() => updateSettings({ mode: 'local' })} data-testid="mode-local" />
          <span>
            <strong>Local AI</strong>
            <br />
            <span className="muted">Runs on this computer. Private and fully offline once a model is installed.</span>
          </span>
        </label>
        <label className={`format-card ${settings.mode === 'cloud' ? 'is-active' : ''}`}>
          <input type="radio" name="ai-mode" checked={settings.mode === 'cloud'} onChange={() => updateSettings({ mode: 'cloud' })} data-testid="mode-cloud" />
          <span>
            <strong>Cloud AI</strong>
            <br />
            <span className="muted">Optional, with your own API key. Stronger models, but the text you send leaves this computer.</span>
          </span>
        </label>
      </div>
      {settings.mode === 'cloud' ? <CloudSetup /> : <AiSetup />}
    </>
  );
}
