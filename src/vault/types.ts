export interface VaultFile {
  id: string;
  filename: string;
  category: 'Apps Script (.gs)' | 'Web App (.html)' | 'Docs';
  summary: string;
  code: string;
}
