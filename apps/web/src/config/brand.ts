/**
 * OfficeForge Suite
 * Designed and built by Arpit Mishra - https://arpitmishra.online
 *
 * Single source of truth for product and author credits. Every surface
 * (website footer, workspace status bar, About page, desktop app) reads from here.
 */
declare const __APP_VERSION__: string;

export const BRAND = {
  name: 'OfficeForge Suite',
  short: 'OfficeForge',
  tagline: 'Spreadsheets, PDFs and file conversion on one workbench.',
  version: __APP_VERSION__,
  author: 'Arpit Mishra',
  authorRole: 'IT Professional',
  website: 'https://arpitmishra.online',
  websiteLabel: 'arpitmishra.online',
} as const;
