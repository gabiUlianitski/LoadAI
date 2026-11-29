import { ComponentConfig } from '../types';

export const SlackConfig: ComponentConfig = {
  type: 'slack',
  category: 'integrations',
  name: 'Slack',
  description: 'Send Slack messages',
  icon: '📢',
  fields: [
    {
      name: 'channel',
      label: 'Channel',
      type: 'text',
      default: '#general',
      required: true,
    },
    {
      name: 'message',
      label: 'Message',
      type: 'textarea',
      placeholder: 'Result: {{step1.output.summary}}',
      required: true,
    },
    {
      name: 'format',
      label: 'Format',
      type: 'select',
      options: ['Plain Text', 'Markdown', 'Rich Blocks'],
      default: 'Markdown',
    },
    {
      name: 'username',
      label: 'Bot Username',
      type: 'text',
      placeholder: 'Workflow Bot',
    },
    {
      name: 'icon_emoji',
      label: 'Icon Emoji',
      type: 'text',
      placeholder: ':robot_face:',
    },
    {
      name: 'thread_ts',
      label: 'Reply to Thread',
      type: 'text',
      placeholder: '{{input.thread_ts}}',
      helpText: 'Thread timestamp to reply to',
    },
  ],
};








