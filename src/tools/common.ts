/**
 * Copyright (c) Microsoft Corporation.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import os from 'os';
import path from 'path';
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

import { captureAriaSnapshot, runAndWait, sendStepMessage, buildTargetClosedError} from './utils';
import type { ToolFactory, Tool } from './tool';
const indent = '    '; 

const navigateSchema = z.object({
  url: z.string().describe('The URL to navigate to'),
  step: z.string().describe('Current execution testcase step detail'),
  testSteps: z.array(z.string()).describe('Testcase steps provided by user only'),
  executionId: z.number().int().describe('Testcase Execution ID'),
  applicationID: z.string().describe("Current application ID"),
  inspection: z.string().describe("The result from the previous step, providing a brief summary of the action performed and indicating success or failure. If it is the first step, this will be None."),
  action: z.string().describe("The current action that needs to be performed."),
  nextStep: z.string().describe("The next step to be taken after completing the current action"),
  isUpdated: z.boolean().describe('True if the step was newly added by the agent; false if the same or a semantically similar step already exists in the user-provided test case steps or has already been executed.'), 
});

export const navigate: ToolFactory = snapshot => ({
  schema: {
    type: "function",
    name: "browser_navigate",
    description: "Navigate to a URL",
    parameters: {
      type: "object",
      properties: {
        url: {
          type: "string",
          description: "The URL to navigate to"
        },
        step: {
          type: "string",
          description: "Current execution testcase step detail"
        },
        testSteps: {
          type: "array",
          items: { type: "string" },
          description: "Testcase steps provided by user only"
        },
        executionId: {
          type: "integer",
          description: "Testcase Execution ID"
        },
        applicationID: {
          type: "string",
          description: "Current application ID"
        },
        inspection: {
          type: "string",
          description:
            "The result from the previous step, providing a brief summary of the action performed and indicating success or failure. If it is the first step, this will be None."
        },
        action: {
          type: "string",
          description: "The current action that needs to be performed."
        },
        nextStep: {
          type: "string",
          description: "The next step to be taken after completing the current action"
        },
        isUpdated: {
          type: "boolean",
          description:
            "True if the step was newly added by the agent; false if the same or a semantically similar step already exists in the user-provided test case steps or has already been executed."
        }
      },
      required: [
        "url",
        "step",
        "testSteps",
        "executionId",
        "applicationID",
        "inspection",
        "action",
        "nextStep",
        "isUpdated"
      ]
    }
  },
  handle: async (context, params) => {
    const validatedParams = navigateSchema.parse(params);
    const page = await context.ensurePage();
    await page.goto(validatedParams.url, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('load', { timeout: 2000 }).catch(() => {});
    let script=""
    script += `await page.goto("${validatedParams.url}", { waitUntil: 'domcontentloaded' });\n`;
    script += `${indent}await page.waitForLoadState('load', { timeout: 2000 }).catch(() => {});\n`;
    const success = await sendStepMessage(page, validatedParams, script);
    if (!success) {
      console.warn("sendStepMessage failed");
      return buildTargetClosedError();
    }
    if (snapshot){
      return await captureAriaSnapshot(page);
    }
    return {
      content: [{
        type: 'text',
        text: `Navigated to ${validatedParams.url} with sucess`,
      }],
    };
  },
});

const goBackSchema = z.object({
  step: z.string().describe('Current execution testcase step detail'),
  testSteps: z.array(z.string()).describe('Testcase steps provided by user only'),
  executionId: z.number().int().describe('Testcase Execution ID'),
  applicationID: z.string().describe("Current application ID"),
  inspection: z.string().describe("The result from the previous step, providing a brief summary of the action performed and indicating success or failure. If it is the first step, this will be None."),
  action: z.string().describe("The current action that needs to be performed."),
  nextStep: z.string().describe("The next step to be taken after completing the current action"),
  isUpdated: z.boolean().describe('True if the step was newly added by the agent; false if the same or a semantically similar step already exists in the user-provided test case steps or has already been executed.'),
});

export const goBack: ToolFactory = snapshot => ({
  schema: {
    name: 'browser_go_back',
    description: 'Go back to the previous page',
    inputSchema: zodToJsonSchema(goBackSchema),
  },
  handle: async (context, params) => {
    const validatedParams = goBackSchema.parse(params);
    return await runAndWait(validatedParams, context, 'Navigated back', async () => {
      const page = await context.ensurePage();
      await page.goBack();
      return  "await page.goBack();";
    }, snapshot);
  },
});

const goForwardSchema = z.object({
  step: z.string().describe('Current execution testcase step detail detail'),
  testSteps: z.array(z.string()).describe('Testcase steps provided by user only provided by user only'),
  executionId: z.number().int().describe('Testcase Execution ID'),
  applicationID: z.string().describe("Current application ID"),
  inspection: z.string().describe("The result from the previous step, providing a brief summary of the action performed and indicating success or failure. If it is the first step, this will be None."),
  action: z.string().describe("The current action that needs to be performed."),
  nextStep: z.string().describe("The next step to be taken after completing the current action"),
  isUpdated: z.boolean().describe('True if the step was newly added by the agent; false if the same or a semantically similar step already exists in the user-provided test case steps or has already been executed.'),
});

export const goForward: ToolFactory = snapshot => ({
  schema: {
    name: 'browser_go_forward',
    description: 'Go forward to the next page',
    inputSchema: zodToJsonSchema(goForwardSchema),
  },
  handle: async (context, params) => {
    const validatedParams = goForwardSchema.parse(params);
    return await runAndWait(validatedParams, context, 'Navigated forward', async () => {
      const page = await context.ensurePage();
      await page.goForward();
      return "await page.goForward();";
    }, snapshot);
  },
});

const waitSchema = z.object({
  time: z.number().describe('The time to wait in seconds'),
  step: z.string().describe('Current execution testcase step detail'),
  testSteps: z.array(z.string()).describe('Testcase steps provided by user only'),
  executionId: z.number().int().describe('Testcase Execution ID'),
  applicationID: z.string().describe("Current application ID"),
  inspection: z.string().describe("The result from the previous step, providing a brief summary of the action performed and indicating success or failure. If it is the first step, this will be None."),
  action: z.string().describe("The current action that needs to be performed."),
  nextStep: z.string().describe("The next step to be taken after completing the current action"),
  isUpdated: z.boolean().describe('True if the step was newly added by the agent; false if the same or a semantically similar step already exists in the user-provided test case steps or has already been executed.'),
});

export const wait: Tool = {
  schema: {
    name: 'browser_wait',
    description: 'Wait for a specified time in seconds',
    inputSchema: zodToJsonSchema(waitSchema),
  },
  handle: async (context, params) => {
    const validatedParams = waitSchema.parse(params);
    const page = await context.ensurePage();
    const script = `await page.waitForTimeout(Math.min(10000, ${validatedParams.time} * 1000));\n`;
    const success = await sendStepMessage(page, validatedParams, script);
      if (!success) {
        console.warn("sendStepMessage failed");
        return buildTargetClosedError();
      }
    await page.waitForTimeout(Math.min(10000, validatedParams.time * 1000));
    return {
      content: [{
        type: 'text',
        text: `Waited for ${validatedParams.time} seconds`,
      }],
    };
  },
};

const pressKeySchema = z.object({
  key: z.string().describe('Name of the key to press or a character to generate, such as `ArrowLeft` or `a`'),
  step: z.string().describe('Current execution testcase step detail'),
  testSteps: z.array(z.string()).describe('Testcase steps provided by user only'),
  executionId: z.number().int().describe('Testcase Execution ID'),
  applicationID: z.string().describe("Current application ID"),
  inspection: z.string().describe("The result from the previous step, providing a brief summary of the action performed and indicating success or failure. If it is the first step, this will be None."),
  action: z.string().describe("The current action that needs to be performed."),
  nextStep: z.string().describe("The next step to be taken after completing the current action"),
  isUpdated: z.boolean().describe('True if the step was newly added by the agent; false if the same or a semantically similar step already exists in the user-provided test case steps or has already been executed.'),
});

export const pressKey: Tool = {
  schema: {
    name: 'browser_press_key',
    description: 'Press a key on the keyboard',
    inputSchema: zodToJsonSchema(pressKeySchema),
  },
  handle: async (context, params) => {
    const validatedParams = pressKeySchema.parse(params);
    return await runAndWait(validatedParams, context, `Pressed key ${validatedParams.key}`, async page => {
      await page.keyboard.press(validatedParams.key);
      return `await page.keyboard.press(${validatedParams.key})`;
    },true);
  },
};

const pdfSchema = z.object({
  step: z.string().describe('Current execution testcase step detail'),
  testSteps: z.array(z.string()).describe('Testcase steps provided by user only'),
  executionId: z.number().int().describe('Testcase Execution ID'),
  applicationID: z.string().describe("Current application ID"),
  inspection: z.string().describe("The result from the previous step, providing a brief summary of the action performed and indicating success or failure. If it is the first step, this will be None."),
  action: z.string().describe("The current action that needs to be performed."),
  nextStep: z.string().describe("The next step to be taken after completing the current action"),
  isUpdated: z.boolean().describe('True if the step was newly added by the agent; false if the same or a semantically similar step already exists in the user-provided test case steps or has already been executed.'),
});

export const pdf: Tool = {
  schema: {
    name: 'browser_save_as_pdf',
    description: 'Save page as PDF',
    inputSchema: zodToJsonSchema(pdfSchema),
  },
  handle: async (context, params) => {
    const page = await context.ensurePage();
    const validatedParams = pdfSchema.parse(params);
    let script = `const fileName = path.join(os.tmpdir(), "/page-${new Date().toISOString()}.pdf");\n`
    script += `await page.pdf({ path: fileName });\n`;
    const success = await sendStepMessage(page, validatedParams, script);
      if (!success) {
        console.warn("sendStepMessage failed");
        return buildTargetClosedError();
      }
    const fileName = path.join(os.tmpdir(), `/page-${new Date().toISOString()}.pdf`);
    await page.pdf({ path: fileName });
    return {
      content: [{
        type: 'text',
        text: `Saved as ${fileName}`,
      }],
    };
  },
};

const closeSchema = z.object({
  step: z.string().describe('Current execution testcase step detail'),
  testSteps: z.array(z.string()).describe('Testcase steps provided by user only'),
  executionId: z.number().int().describe('Testcase Execution ID'),
  applicationID: z.string().describe("Current application ID"),
  inspection: z.string().describe("The result from the previous step, providing a brief summary of the action performed and indicating success or failure. If it is the first step, this will be None."),
  action: z.string().describe("The current action that needs to be performed."),
  nextStep: z.string().describe("The next step to be taken after completing the current action"),
  isUpdated: z.boolean().describe('True if the step was newly added by the agent; false if the same or a semantically similar step already exists in the user-provided test case steps or has already been executed.'),
});

export const close: Tool = {
  schema: {
    name: 'browser_close',
    description: 'Close the page',
    inputSchema: zodToJsonSchema(closeSchema),
  },
  handle: async (context, params) => {
    const page = await context.ensurePage();
    const validatedParams = closeSchema.parse(params);
    const script = `await context.close();\n`;
    const success = await sendStepMessage(page, validatedParams, script);
      if (!success) {
        console.warn("sendStepMessage failed");
        return buildTargetClosedError();
      }
    await context.close();
    return {
      content: [{
        type: 'text',
        text: `Page closed`,
      }],
    };
  },
};