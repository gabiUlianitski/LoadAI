import { ComponentConfig } from '../types';

export const ImageGenConfig: ComponentConfig = {
  type: 'image-gen',
  category: 'ai',
  name: 'Image Generation',
  description: 'DALL-E, Imagen, Midjourney',
  icon: '🎨',
  fields: [
    {
      name: 'provider',
      label: 'Provider',
      type: 'select',
      options: [
        'DALL-E 3 (OpenAI)',
        'Imagen 4 (Google)',
        'Gemini Image',
        'Stable Diffusion',
      ],
      default: 'DALL-E 3 (OpenAI)',
    },
    {
      name: 'prompt',
      label: 'Image Prompt',
      type: 'textarea',
      placeholder: 'A professional photo of...',
      required: true,
    },
    {
      name: 'negative_prompt',
      label: 'Negative Prompt',
      type: 'textarea',
      placeholder: 'blurry, low quality, distorted',
      helpText: 'What to avoid in the image',
    },
    {
      name: 'style',
      label: 'Style',
      type: 'select',
      options: ['Photorealistic', 'Artistic', 'Cartoon', '3D Render', 'Watercolor', 'Oil Painting'],
      default: 'Photorealistic',
    },
    {
      name: 'size',
      label: 'Size',
      type: 'select',
      options: ['Square (1024x1024)', 'Wide (1792x1024)', 'Tall (1024x1792)'],
      default: 'Square (1024x1024)',
    },
    {
      name: 'quality',
      label: 'Quality',
      type: 'select',
      options: ['standard', 'hd'],
      default: 'standard',
    },
    {
      name: 'num_images',
      label: 'Number of Images',
      type: 'number',
      default: 1,
    },
  ],
};








