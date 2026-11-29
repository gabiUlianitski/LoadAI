import { ComponentConfig } from '../types';

export const FirecrawlConfig: ComponentConfig = {
  type: 'firecrawl',
  category: 'scraping',
  name: 'Firecrawl',
  description: 'Fast public web scraping',
  icon: '🔥',
  fields: [
    {
      name: 'url',
      label: 'URL to Scrape',
      type: 'text',
      placeholder: 'https://example.com',
      required: true,
    },
    {
      name: 'output_format',
      label: 'Output Format',
      type: 'select',
      options: ['Markdown', 'HTML', 'Screenshot', 'All (Markdown + Screenshot)'],
      default: 'Markdown',
    },
    {
      name: 'wait_time',
      label: 'Wait Time (ms)',
      type: 'number',
      default: 2000,
      helpText: 'Time to wait for dynamic content',
    },
    {
      name: 'include_links',
      label: 'Include Links',
      type: 'boolean',
      default: true,
    },
    {
      name: 'exclude_selectors',
      label: 'Exclude Selectors',
      type: 'text',
      placeholder: '.ads, .popup, #cookie-banner',
      helpText: 'CSS selectors to exclude from scraping',
    },
  ],
};








