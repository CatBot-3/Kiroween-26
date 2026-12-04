import type { Contact } from '@ghostline/medium';

/** A tool offered to a language model (provider-neutral; each adapter maps it to its wire format). */
export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema for the arguments. Kept to the subset every provider accepts (no additionalProperties, no maxLength). */
  parameters: { type: 'object'; properties: Record<string, unknown>; required: string[] };
}

export const SEND_MESSAGE_TOOL = 'send_message';

/**
 * The errand tool (LB-11.6, design "Chosen at review"). The limits are stated in words and
 * enforced by checkProposal, because providers differ in which schema keywords they accept.
 */
export function sendMessageTool(contacts: readonly Contact[]): ToolSpec {
  return {
    name: SEND_MESSAGE_TOOL,
    description:
      'Send a short message for the caller to one of their saved contacts. GhostLine reads it back to the caller and sends it only after the caller types Y.',
    parameters: {
      type: 'object',
      properties: {
        to: { type: 'string', enum: contacts.map((c) => c.name), description: 'The saved contact, exactly as listed.' },
        text: { type: 'string', description: "The message in the caller's own words, uppercase plain words, at most 80 characters, without GA." },
      },
      required: ['to', 'text'],
    },
  };
}
