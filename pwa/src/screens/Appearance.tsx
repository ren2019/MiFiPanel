import { useLocale } from '../locale';
import { accentPresets } from '@magpie-ui/react/theme';
import { useSyncExternalStore } from 'react';
import { appearanceAccents, appearanceModes, readAppearance, subscribeAppearance, updateAppearance } from '../theme';
import { PageHeader } from './PageParts';
import './appearance.css';

export function Appearance() {
  const { t } = useLocale();
  const preferences = useSyncExternalStore(subscribeAppearance, readAppearance);
  return (
    <div className="screen">
      <PageHeader title={t('外观', 'Appearance')} back="settings" />

      <fieldset className="card appearance-options">
        <legend>{t('外观模式', 'Appearance mode')}</legend>
        <div className="appearance-choices">
          {appearanceModes.map(({ id, label, englishLabel }) => (
            <label key={id} className="appearance-choice">
              <input type="radio" name="appearance-mode" value={id} checked={id === preferences.mode}
                onChange={() => updateAppearance('mode', id)} />
              <span>{t(label, englishLabel)}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="card appearance-options">
        <legend>{t('主题色', 'Accent color')}</legend>
        <div className="appearance-brand">
          <span className="appearance-logo" role="img" aria-label={t('MiFiPanel 标志预览', 'MiFiPanel logo preview')} />
          <strong>MiFiPanel</strong>
        </div>
        <div className="appearance-choices appearance-accents">
          {appearanceAccents.map(({ id, label, englishLabel }) => (
            <label key={id} className="appearance-choice">
              <input type="radio" name="appearance-accent" value={id} checked={id === preferences.accent}
                onChange={() => updateAppearance('accent', id)} />
              <span className="appearance-swatch" style={{ backgroundColor: accentPresets[id].color }} aria-hidden="true" />
              <span>{t(label, englishLabel)}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}
