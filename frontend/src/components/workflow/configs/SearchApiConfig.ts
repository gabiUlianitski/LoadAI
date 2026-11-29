import { ComponentConfig } from '../types';

export const SearchApiConfig: ComponentConfig = {
  type: 'searchapi',
  category: 'scraping',
  name: 'SearchAPI',
  description: 'Google search integration',
  icon: '🔍',
  fields: [
    {
      name: 'engine',
      label: 'Search Engine',
      type: 'select',
      options: ['Google Search', 'Google News', 'Google Maps', 'YouTube', 'Bing'],
      default: 'Google Search',
    },
    {
      name: 'query',
      label: 'Search Query',
      type: 'text',
      placeholder: '{{input.search_term}}',
      required: true,
    },
    {
      name: 'num_results',
      label: 'Number of Results',
      type: 'number',
      default: 10,
    },
    {
      name: 'location',
      label: 'Location',
      type: 'text',
      placeholder: 'Israel',
      helpText: 'For localized results',
    },
    {
      name: 'language',
      label: 'Language',
      type: 'select',
      options: ['en', 'he', 'ar', 'ru', 'es', 'fr', 'de'],
      default: 'en',
    },
  ],
};








