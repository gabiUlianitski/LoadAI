import { ComponentConfig } from '../types';

export const VideoGenConfig: ComponentConfig = {
  type: 'video-gen',
  category: 'ai',
  name: 'Video Generation',
  description: 'Veo video generator',
  icon: '🎬',
  fields: [
    {
      name: 'model',
      label: 'Model',
      type: 'select',
      options: ['Veo 3.1 Fast', 'Veo 3.1 Premium', 'Runway Gen-3'],
      default: 'Veo 3.1 Premium',
    },
    {
      name: 'prompt',
      label: 'Video Prompt',
      type: 'textarea',
      placeholder: 'A cinematic shot of...',
      required: true,
    },
    {
      name: 'duration',
      label: 'Duration',
      type: 'select',
      options: ['8 seconds', '22 seconds', '36 seconds', '64 seconds'],
      default: '8 seconds',
    },
    {
      name: 'aspect_ratio',
      label: 'Aspect Ratio',
      type: 'select',
      options: ['16:9 (Horizontal)', '9:16 (Vertical)', '1:1 (Square)'],
      default: '16:9 (Horizontal)',
    },
    {
      name: 'reference_image',
      label: 'Reference Image URL',
      type: 'text',
      placeholder: 'https://...',
      helpText: 'Optional: Use an image as reference',
    },
    {
      name: 'run_in_background',
      label: 'Run in Background',
      type: 'boolean',
      default: true,
      helpText: '⚠️ Recommended for videos >30s',
    },
  ],
};








