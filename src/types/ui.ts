export type DeviceMode = 'desktop' | 'tablet' | 'mobile';
export type DeviceModeSetting = 'auto' | DeviceMode;
export type ThemeMode = 'light' | 'dark';
export type RightPanelTab = 'backlinks' | 'graph' | 'toc' | 'research';
export type MobileTab = 'notes' | 'editor' | 'graph' | 'settings';

export interface ToastMessage {
  id: string;
  text: string;
  tone?: 'info' | 'success' | 'warning' | 'error';
  actionLabel?: string;
  onAction?: () => void;
}
