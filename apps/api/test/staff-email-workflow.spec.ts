import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from '@jest/globals';

type Workflow = {
  active: boolean;
  pinData: Record<string, unknown>;
  nodes: {
    name: string;
    type: string;
    credentials?: unknown;
    parameters: Record<string, unknown>;
  }[];
  connections: Record<
    string,
    { main: { node: string; type: string; index: number }[][] }
  >;
};
const workflow = JSON.parse(
  readFileSync(
    resolve('../../workflows/n8n/devicecare-staff-email.json'),
    'utf8',
  ),
) as Workflow;
const node = (name: string) =>
  workflow.nodes.find((item) => item.name === name)!;
const next = (name: string) => workflow.connections[name]!.main[0]![0]!.node;

describe('Importable local staff-email workflow', () => {
  it('imports inactive without credentials or pinned case data', () => {
    expect(workflow.active).toBe(false);
    expect(workflow.pinData).toEqual({});
    expect(workflow.nodes.every((item) => !item.credentials)).toBe(true);
    expect(node('Webhook').parameters).toMatchObject({
      authentication: 'headerAuth',
      responseMode: 'responseNode',
      path: 'devicecare-staff-email',
    });
  });

  it.each([
    [
      'HTTP Request',
      'Email admin',
      'Confirm admin email',
      'admin@devicecare.test',
    ],
    [
      'Prepare decision preview',
      'Email support',
      'Confirm support email',
      'support@devicecare.test',
    ],
  ])(
    'confirms %s only after sending the prepared local email',
    (prepare, send, respond, recipient) => {
      expect(node(prepare).parameters.url).toBe(
        'http://host.docker.internal:4001/api/internal/automation/staff-email',
      );
      expect(node(prepare).parameters.bodyParameters).toEqual({
        parameters: [{ name: 'eventId', value: '={{ $json.body.eventId }}' }],
      });
      expect(next(prepare)).toBe(send);
      expect(next(send)).toBe(respond);
      expect(node(send).parameters).toMatchObject({
        toEmail: recipient,
        emailFormat: 'text',
        options: { appendAttribution: false },
      });
      const email = {
        subject: 'Fictional notification',
        text: 'Recorded facts only.',
        claimPath: '/claims/fictional-id',
      };
      const expression = (node(send).parameters.text as string).slice(3, -2);
      expect(runInNewContext(expression, { $json: { email } })).toBe(
        `${email.text}\n\nOpen claim (sign-in and permissions required): http://127.0.0.1:5173${email.claimPath}`,
      );
      const confirmation = {
        eventId: 'fictional-event',
        status: 'processed',
        notificationId: 'fictional-preview',
      };
      const responseExpression = (
        node(respond).parameters.responseBody as string
      ).slice(3, -2);
      expect(
        runInNewContext(responseExpression, {
          $: (name: string) => {
            expect(name).toBe(prepare);
            return { item: { json: { confirmation } } };
          },
        }),
      ).toBe(confirmation);
    },
  );

  it('routes submissions, overdue assessments and decisions to separate branches', () => {
    const rules = node('Switch').parameters.rules as {
      values: { conditions: { conditions: { rightValue: string }[] } }[];
    };
    expect(
      rules.values.map((rule) => rule.conditions.conditions[0]!.rightValue),
    ).toEqual(['claim.submitted', 'assessment.overdue', 'decision.recorded']);
    expect(
      workflow.connections.Switch!.main.map((branch) => branch[0]!.node),
    ).toEqual(['HTTP Request', 'HTTP Request1', 'Prepare decision preview']);
    expect(next('HTTP Request1')).toBe('Respond to Webhook');
    expect(node('HTTP Request1').parameters.url).toBe(
      'http://host.docker.internal:4001/api/internal/automation/assessment-overdue',
    );
  });
});
