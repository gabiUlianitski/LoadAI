import { ComponentConfig } from '../types';

export const FirecrawlConfig: ComponentConfig = {
  type: 'firecrawl',
  category: 'scraping',
  name: 'Firecrawl',
  description: 'Extract clean Markdown, HTML, and structured links from any webpage',
  icon: 'globe',
  tabs: [
    { id: 'basic', label: 'General' },
    { id: 'rules', label: 'Cleaning & Rules' },
    { id: 'headers', label: 'Headers & Auth' },
  ],
  fields: [
    { name: 'url', label: 'URL to Scrape', type: 'text', placeholder: 'https://example.com', required: true, tab: 'studio_top' },
    { name: 'connector_id', label: 'Scrape Connector', type: 'connector', connectorCategories: ['scrape'], connectorProviders: ['firecrawl'], required: true, tab: 'basic', helpText: 'Select a saved Scrape Connector (provides Base URL & Scrape Engine)' },
    { name: 'output_format', label: 'Output Format', type: 'select', options: ['Markdown', 'HTML', 'All (Markdown + HTML)'], default: 'Markdown', tab: 'basic' },
    { name: 'wait_time', label: 'Page Render Wait (ms)', type: 'number', default: 1000, tab: 'basic', helpText: 'Wait time for dynamic content before capturing' },
    { name: 'exclude_selectors', label: 'Exclude Tags / CSS Selectors', type: 'text', placeholder: 'nav, footer, header, .ads, #cookie-banner', tab: 'rules', helpText: 'Comma-separated tags, .classes, or #IDs to strip' },
    { name: 'start_after', label: 'Start Output From Marker', type: 'text', placeholder: 'Pick visually on the right or type exact text', tab: 'rules', helpText: 'Discard everything before this text line' },
    { name: 'end_before', label: 'Stop Output Before Marker', type: 'text', placeholder: 'Pick visually on the right or type exact text', tab: 'rules', helpText: 'Discard everything starting from this text line' },
    { name: 'include_links', label: 'Preserve Hyperlinks in Markdown', type: 'boolean', default: true, tab: 'rules' },
    { name: 'headers', label: 'Custom Request Headers / Cookie (JSON)', type: 'textarea', placeholder: '{"Cookie": "session=...", "Accept-Language": "he-IL,he;q=0.9"}', tab: 'headers', helpText: 'Optional JSON object or Key: Value lines' },
  ],
};
