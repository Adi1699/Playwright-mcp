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

import { z } from 'zod';
import zodToJsonSchema from 'zod-to-json-schema';

import { captureAriaSnapshot, generateLocator, runAndWait, sendStepMessage} from './utils';

import type * as playwright from 'playwright';
import type { Tool } from './tool';
import { console } from 'node:inspector/promises';
const indent = '    '; // 4 spaces

export const snapshot: Tool = {
  schema: {
    name: 'browser_snapshot',
    description: 'Capture accessibility snapshot of the current page, this is better than screenshot',
    inputSchema: zodToJsonSchema(z.object({})),
  },

  handle: async context => {
    return await captureAriaSnapshot(await context.ensurePage());
  },
};

const elementSchema = z.object({
  element: z.string().describe('Human-readable element description used to obtain permission to interact with the element'),
  ref: z.string().describe('Exact target element reference from the page snapshot'),
  step: z.string().describe('Current execution testcase step detail'),
  testSteps: z.array(z.string()).describe('Testcase steps provided by user only'),
  executionId: z.number().int().describe('Testcase Execution ID'),
  applicationID: z.string().describe("Current application ID"),
  inspection: z.string().describe("The result from the previous step, providing a brief summary of the action performed and indicating success or failure. If it is the first step, this will be None."),
  action: z.string().describe("The current action that needs to be performed."),
  nextStep: z.string().describe("The next step to be taken after completing the current action"),
  isUpdated: z.boolean().describe('True if the step was newly added by the agent; false if the same or a semantically similar step already exists in the user-provided test case steps or has already been executed.'),
});

export const click: Tool = {
  schema: {
    name: 'browser_click',
    description: 'Perform click on a web page',
    inputSchema: zodToJsonSchema(elementSchema),
  },

  handle: async (context, params) => {
    const validatedParams = elementSchema.parse(params);
    let script =""
    return runAndWait(validatedParams, context, `"${validatedParams.element}" clicked`, async page => {
      const locator =  refLocator(page, validatedParams.ref);
      script += `await page.${await generateLocator(locator)}.click();\n`;
      await locator.click();
      script += `${indent}await page.waitForLoadState('load', { timeout: 2000 }).catch(() => {});\n`;
      return script;
    }, true);
  },
};

const dragSchema = z.object({
  startElement: z.string().describe('Human-readable source element description used to obtain the permission to interact with the element'),
  startRef: z.string().describe('Exact source element reference from the page snapshot'),
  endElement: z.string().describe('Human-readable target element description used to obtain the permission to interact with the element'),
  endRef: z.string().describe('Exact target element reference from the page snapshot'),
  step: z.string().describe('Current execution testcase step detail'),
  testSteps: z.array(z.string()).describe('Testcase steps provided by user only'),
  executionId: z.number().int().describe('Testcase Execution ID'),
  applicationID: z.string().describe("Current application ID"),
  inspection: z.string().describe("The result from the previous step, providing a brief summary of the action performed and indicating success or failure. If it is the first step, this will be None."),
  action: z.string().describe("The current action that needs to be performed."),
  nextStep: z.string().describe("The next step to be taken after completing the current action"),
  isUpdated: z.boolean().describe('True if the step was newly added by the agent; false if the same or a semantically similar step already exists in the user-provided test case steps or has already been executed.'),
});

export const drag: Tool = {
  schema: {
    name: 'browser_drag',
    description: 'Perform drag and drop between two elements',
    inputSchema: zodToJsonSchema(dragSchema),
  },

  handle: async (context, params) => {
    const validatedParams = dragSchema.parse(params);
    return runAndWait(validatedParams, context, `Dragged "${validatedParams.startElement}" to "${validatedParams.endElement}"`, async page => {
      const startLocator = refLocator(page, validatedParams.startRef);
      const endLocator = refLocator(page, validatedParams.endRef);
      await startLocator.dragTo(endLocator);
      const script = `await ${await generateLocator(startLocator)}.dragTo(${await generateLocator(endLocator)});\n`
      return script;
    }, true);
  },
};

export const hover: Tool = {
  schema: {
    name: 'browser_hover',
    description: 'Hover over element on page',
    inputSchema: zodToJsonSchema(elementSchema),
  },

  handle: async (context, params) => {
    const validatedParams = elementSchema.parse(params);
    return runAndWait(validatedParams, context, `Hovered over "${validatedParams.element}"`, async page => {
      const locator =  refLocator(page, validatedParams.ref)
      const script = `await page.${await generateLocator(locator)}.hover();\n`
      locator.hover();
      return script;
    }, true);
  },
};


const typeSchema = elementSchema.extend({
  text: z.string().describe('Text to type into the element'),
  submit: z.boolean().describe('Whether to submit entered text (press Enter after)')
});

export const type: Tool = {
  schema: {
    name: 'browser_type',
    description: 'Type text into editable element',
    inputSchema: zodToJsonSchema(typeSchema),
  },

  handle: async (context, params) => {
    const validatedParams = typeSchema.parse(params);
    const page = await context.ensurePage();
    const locator = refLocator(page, validatedParams.ref);
    let locatorString = await generateLocator(locator);
    let script = "";
    
    return await runAndWait(
      validatedParams,
      context,
      `Typed "${validatedParams.text}" into "${validatedParams.element}"`,
      async page => {
        if (!validatedParams.step.toLowerCase().includes("duration")) {
          await locator.fill(validatedParams.text);
          script += `await page.${locatorString}.fill("${validatedParams.text}");\n`;
        }
        if (validatedParams.submit) {
          await locator.press('ArrowDown');
          await locator.press('Enter');
          script += `${indent}await page.${locatorString}.press("ArrowDown");\n`;
          script += `${indent}await page.${locatorString}.press("Enter");\n`;
        }
      return script;
      },
      true
    );
  },
};


const selectOptionSchema = elementSchema.extend({
  values: z.array(z.string()).describe('Array of values to select in the dropdown. This can be a single value or multiple values.')
});

export const selectOption: Tool = {
  schema: {
    name: 'browser_select_option',
    description: 'Select an option in a dropdown',
    inputSchema: zodToJsonSchema(selectOptionSchema),
  },

  handle: async (context, params) => {
    const validatedParams = selectOptionSchema.parse(params);
    const data = await runAndWait(validatedParams, context, `Selected option in "${validatedParams.element}"`, async page => {
      const locator = refLocator(page, validatedParams.ref);
      let success = false;
      let locatorString = await generateLocator(locator);
      let script = "";
      try {
        await locator.selectOption(validatedParams.values);
        script = `await page.${locatorString}.selectOption(${validatedParams.values});\n`;
        success = true;
        return script;
      } catch (err1) {
        try {
          if (!validatedParams.step.toLowerCase().includes("duration")) {
            await locator.fill(validatedParams.values[0]);
            await locator.press('ArrowDown');
            await locator.press('Enter');
            script+= `await page.${locatorString}.fill(${validatedParams.values[0]});`
            script+= `\n await page.${locatorString}.press('ArrowDown');`;
            script+= `\n await page.${locatorString}.press('Enter');`;
            success = true;
            return script;
          } else {
            await locator.press('ArrowDown');
            await locator.press('Enter');
            script+= `await page.${locatorString}.press('ArrowDown');`;
            script+= `\n await page.${locatorString}.press('Enter');`;
            success = true;
            return script;
          }
        } catch (err2) {
          console.error("❌ Fallback selection also failed:", err2);
        }
      }
    
      if (!success) {
        throw new Error("Failed to select option using both selectOption and fallback method.");
      }
    }, true);
    
    return data
  },
};

function refLocator(page: playwright.Page, ref: string): playwright.Locator {
  return page.locator(`aria-ref=${ref}`);
}
