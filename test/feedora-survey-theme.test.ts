import { describe, expect, it } from 'vitest';
import {
  contrastRatio,
  normalizeHex,
  parsePadding,
  resolveFontFamily,
  resolveHeaderImageUri,
  resolveSurveyTheme,
  SURVEY_THEME_DEFAULTS,
} from '../apps/feedora-showcase/src/domain/surveyTheme';

describe('survey theme resolution', () => {
  it('falls back to the web defaults when the theme is missing', () => {
    const t = resolveSurveyTheme(undefined);
    expect(t.background).toBe(SURVEY_THEME_DEFAULTS.background);
    expect(t.accent).toBe('#14140F');
    expect(t.button).toMatchObject({ background: '#14140F', text: '#FFFFFF', radius: 6, paddingVertical: 13, paddingHorizontal: 32, fontSize: 15 });
    expect(t.headerImageUri).toBeNull();
    expect(t.submitLabel).toBe('Submit response');
  });

  it('applies valid creator values', () => {
    const t = resolveSurveyTheme({
      themeAccent: '#1f4d8f', themeBg: '#fff', btnColor: '#FFD400', btnRadius: '20', btnPadding: '10px 20px', btnFontSize: '18px', submitLabel: 'Send',
    });
    expect(t.accent).toBe('#1F4D8F');
    expect(t.background).toBe('#FFFFFF');
    expect(t.button).toMatchObject({ background: '#FFD400', radius: 20, paddingVertical: 10, paddingHorizontal: 20, fontSize: 18 });
    expect(t.button.text).toBe('#14140F'); // dark text on yellow
    expect(t.submitLabel).toBe('Send');
  });

  it('ignores invalid values instead of crashing', () => {
    const t = resolveSurveyTheme({ themeAccent: 'red; drop', themeBg: 42, btnRadius: 'big', btnPadding: 'auto', btnFontSize: '999px' } as never);
    expect(t.accent).toBe('#14140F');
    expect(t.background).toBe('#FAFAF7');
    expect(t.button.radius).toBe(6);
    expect(t.button.paddingVertical).toBe(13);
    expect(t.button.fontSize).toBe(24); // clamped
    expect(normalizeHex('#12345')).toBeNull();
  });

  it('keeps text and accent readable on dark or low-contrast backgrounds', () => {
    const dark = resolveSurveyTheme({ themeBg: '#111111', themeAccent: '#14140F' });
    expect(dark.text).toBe('#FFFFFF');
    expect(contrastRatio(dark.text, dark.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(dark.accentOnBackground, dark.background)).toBeGreaterThanOrEqual(3);
    const pale = resolveSurveyTheme({ themeBg: '#FFFFFF', themeAccent: '#FFFF66' });
    expect(pale.accent).toBe('#FFFF66');
    expect(pale.accentOnBackground).toBe('#14140F');
    expect(contrastRatio(pale.mutedText, pale.background)).toBeGreaterThanOrEqual(4.5);
  });

  it('parses padding shorthands', () => {
    expect(parsePadding('12px')).toEqual({ vertical: 12, horizontal: 12 });
    expect(parsePadding('8px 16px 10px 16px')).toEqual({ vertical: 8, horizontal: 16 });
    expect(parsePadding('0 200px')).toEqual({ vertical: 4, horizontal: 48 });
  });

  it('maps CSS font stacks per platform', () => {
    expect(resolveFontFamily("'Instrument Serif',serif", 'ios')).toBe('Georgia');
    expect(resolveFontFamily("'Inter',sans-serif", 'android')).toBe('sans-serif');
    expect(resolveFontFamily("'Courier New',monospace", 'android')).toBe('monospace');
    expect(resolveFontFamily("'Inter',sans-serif", 'web')).toBe("'Inter',sans-serif");
    expect(resolveFontFamily('x;}body{', 'web')).toBeUndefined();
  });

  it('only accepts http(s) or server-relative header image URLs', () => {
    expect(resolveHeaderImageUri('/api/v1/surveys/u/header-image/?v=1', 'https://api.example/')).toBe('https://api.example/api/v1/surveys/u/header-image/?v=1');
    expect(resolveHeaderImageUri('https://cdn.example/h.png')).toBe('https://cdn.example/h.png');
    expect(resolveHeaderImageUri('javascript:alert(1)', 'https://a')).toBeNull();
    expect(resolveHeaderImageUri('//evil.example/x.png', 'https://a')).toBeNull();
    expect(resolveHeaderImageUri(null)).toBeNull();
  });
});
