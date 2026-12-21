import { ComponentConfig } from '../types';

export const SearchApiConfig: ComponentConfig = {
  type: 'searchapi',
  category: 'scraping',
  name: 'SearchAPI',
  description: 'Web search via SearchAPI, Serper, Tavily, or DuckDuckGo fallback',
  icon: '??',
  fields: [
    {
      name: 'connector_id',
      label: 'Scrape Connector',
      type: 'connector',
      connectorCategories: ['scrape'],
      connectorProviders: ['searchapi'],
      required: true,
      helpText: 'Select a saved Scrape Connector (provides Search Provider & API Key)',
    },
    { name: 'engine', label: 'Search Engine', type: 'select', options: ['Google Search', 'Google News', 'Bing'], default: 'Google Search' },
    { name: 'query', label: 'Search Query', type: 'text', placeholder: 'latest RAG vector database benchmarks', required: true },
    { name: 'num_results', label: 'Number of Results', type: 'number', default: 10 },
    { name: 'location', label: 'Location (Optional)', type: 'text', placeholder: 'Leave blank for current IP location (e.g. Tel Aviv, Israel)', tab: 'basic', helpText: 'Optional - leave blank to use your current IP location, or enter a city/country to override' },
    { name: 'language', label: 'Language', type: 'select', options: ['en', 'he', 'ar', 'ru', 'es', 'fr', 'de'], default: 'en' },
  ],
};
