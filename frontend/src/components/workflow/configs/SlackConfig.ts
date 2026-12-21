import { ComponentConfig } from '../types';

export const SlackSourceConfig: ComponentConfig = {
  type: 'slack-source',
  category: 'vector',
  name: 'Slack Source',
  description: 'Read messages & threads from a Slack channel',
  icon: '💬',
  fields: [
    { name: 'connector_id', label: 'Slack Connector', type: 'connector', connectorCategories: ['integrations'], required: false, helpText: 'Select a saved Slack connector with a Bot Token (xoxb-...)' },
    { name: 'channel', label: 'Channel', type: 'text', default: '#general', placeholder: '#social or C01234567', required: true },
    { name: 'limit', label: 'Max Messages', type: 'number', default: 50, required: false },
    { name: 'include_threads', label: 'Include Thread Replies', type: 'boolean', default: false },
    { name: 'include_bots', label: 'Include Bot Messages', type: 'boolean', default: false },
    { name: 'oldest', label: 'Oldest Timestamp (optional)', type: 'text', placeholder: '1700000000.000000' },
  ],
  outputFields: [
    { name: 'records', type: 'array', description: 'List of message records' },
    { name: 'records[].text', type: 'string', description: 'Message text content' },
    { name: 'records[].user', type: 'string', description: 'Slack user ID' },
    { name: 'records[].user_name', type: 'string', description: 'Resolved user display name' },
    { name: 'records[].channel', type: 'string', description: 'Channel ID' },
    { name: 'records[].channel_name', type: 'string', description: 'Channel name' },
    { name: 'records[].ts', type: 'string', description: 'Message timestamp ID' },
    { name: 'records[].thread_ts', type: 'string', description: 'Parent thread timestamp' },
    { name: 'records[].is_reply', type: 'boolean', description: 'True if message is a thread reply' },
    { name: 'count', type: 'number', description: 'Total messages returned' },
    { name: 'channel', type: 'string', description: 'Requested channel name' },
    { name: 'channel_id', type: 'string', description: 'Resolved Slack channel ID' },
  ],
};

export const SlackTargetConfig: ComponentConfig = {
  type: 'slack-target',
  category: 'vector',
  name: 'Slack Target',
  description: 'Send messages to a Slack channel',
  icon: '📨',
  fields: [
    { name: 'connector_id', label: 'Slack Connector', type: 'connector', connectorCategories: ['integrations'], required: false, helpText: 'Select a saved Slack connector (or falls back to SLACK_BOT_TOKEN)' },
    { name: 'channel', label: 'Channel', type: 'text', default: '#general', required: true },
    { name: 'message', label: 'Message', type: 'textarea', placeholder: 'Result: {{step1.output.summary}} (or leave blank to send upstream records)', required: false },
    { name: 'format', label: 'Format', type: 'select', options: ['Plain Text', 'Markdown', 'Rich Blocks'], default: 'Markdown' },
    { name: 'username', label: 'Bot Username', type: 'text', placeholder: 'Workflow Bot' },
    { name: 'icon_emoji', label: 'Icon Emoji', type: 'text', placeholder: ':robot_face:' },
    { name: 'thread_ts', label: 'Reply to Thread', type: 'text', placeholder: '{{input.thread_ts}}' },
  ],
};

export const SlackConfig: ComponentConfig = { ...SlackTargetConfig, type: 'slack' };
