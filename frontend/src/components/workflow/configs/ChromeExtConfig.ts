import { ComponentConfig } from '../types';

export const ChromeExtConfig: ComponentConfig = {
  type: 'chrome-ext',
  category: 'scraping',
  name: 'Chrome Extension',
  description: 'Authenticated scraping',
  icon: '🌐',
  fields: [
    {
      name: 'url',
      label: 'URL to Visit',
      type: 'text',
      placeholder: 'https://linkedin.com/...',
      required: true,
    },
    {
      name: 'wait_load',
      label: 'Wait for Load (seconds)',
      type: 'number',
      default: 5,
    },
    {
      name: 'scroll_behavior',
      label: 'Scroll Behavior',
      type: 'select',
      options: ['No scroll', 'Scroll to bottom', 'Infinite scroll (with limit)'],
      default: 'Scroll to bottom',
    },
    {
      name: 'scroll_limit',
      label: 'Scroll Limit',
      type: 'number',
      default: 10,
      helpText: 'Max scrolls for infinite scroll mode',
    },
    {
      name: 'extract_selector',
      label: 'Extract Selector',
      type: 'text',
      placeholder: '.post, .item, article',
      helpText: 'CSS selector for content to extract',
    },
  ],
};








