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

import type * as playwright from 'playwright';
import type { ToolResult } from './tool';
import type { Context } from '../context';
import { insertedStepMap, pool, socketServer } from '../server';
import { EXECUTION_STEPS_TABLE } from '../executionContext';

async function waitForCompletion<R>(page: playwright.Page, callback: () => Promise<R>): Promise<R> {
  const requests = new Set<playwright.Request>();
  let frameNavigated = false;
  let waitCallback: () => void = () => {};
  const waitBarrier = new Promise<void>(f => { waitCallback = f; });

  const requestListener = (request: playwright.Request) => requests.add(request);
  const requestFinishedListener = (request: playwright.Request) => {
    requests.delete(request);
    if (!requests.size)
      waitCallback();
  };

  const frameNavigateListener = (frame: playwright.Frame) => {
    if (frame.parentFrame())
      return;
    frameNavigated = true;
    dispose();
    clearTimeout(timeout);
    void frame.waitForLoadState('load').then(() => {
      waitCallback();
    });
  };

  const onTimeout = () => {
    dispose();
    waitCallback();
  };

  page.on('request', requestListener);
  page.on('requestfinished', requestFinishedListener);
  page.on('framenavigated', frameNavigateListener);
  const timeout = setTimeout(onTimeout, 10000);

  const dispose = () => {
    page.off('request', requestListener);
    page.off('requestfinished', requestFinishedListener);
    page.off('framenavigated', frameNavigateListener);
    clearTimeout(timeout);
  };

  try {
    const result = await callback();
    if (!requests.size && !frameNavigated)
      waitCallback();
    await waitBarrier;
    await page.evaluate(() => new Promise(f => setTimeout(f, 1000)));
    return result;
  } finally {
    dispose();
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, ms));
}
function waitForClientMessageWithTimeout(applicationID: string, timeout = 30000): Promise<string> {
  return Promise.race([
    // socketServer.waitForClientMessage(applicationID),
    new Promise<string>(resolve => setTimeout(() => resolve("timeout"), timeout))
  ]);
}

export async function runAndWait(
  validatedParams: any, 
  context: Context,
  status: string,
  callback: (page: playwright.Page) => Promise<any>,
  snapshot: boolean = false,
): Promise<ToolResult> {
  let page: playwright.Page | any; 
  let script = "";
  try { 
    page = await context.ensurePage();
    const locator =  refLocator(page, validatedParams.ref);
    script = `await page.${await generateLocator(locator)}.click();\n`;
    script = await waitForCompletion(page, () => callback(page)); 
    const success = await sendStepMessage(page, validatedParams, script);
    if (!success) {
      console.warn("sendStepMessage failed");
      return buildTargetClosedError();
    }
    return snapshot ? captureAriaSnapshot(page, status) : { content: [{ type: 'text', text: status }] };
  } catch (error) {
    console.warn("error ...........", error)
    if (
      error instanceof Error &&
      error.message.includes("Execution context was destroyed, most likely because of a navigation")
    ) {
      page = await context.ensurePage();
      const success = await sendStepMessage(page, validatedParams, script);
      if (!success) {
        console.warn("sendStepMessage failed");
        return buildTargetClosedError();
      }
      return snapshot ? captureAriaSnapshot(page, status) : { content: [{ type: 'text', text: status }] };
    }
    else if (
        error instanceof Error &&
        error.message.includes("Target page, context or browser has been closed")
      ){
        return buildTargetClosedError();
    }
    else {
      console.warn("error ...........", error)
    // commented for Future reference Human in loop feature.
    // console.error(`Error in runAndWait:`, error);
    // socketServer.sendHumanMessage(validatedParams.applicationID, `Unable to perform the step ${validatedParams.step}, please perform it manually`);
    // message = await waitForClientMessageWithTimeout(validatedParams.applicationID);
    // await page.waitForTimeout(10000);
    // try {
    //   message = await socketServer.waitForClientMessage(validatedParams.applicationID);
    //   console.warn("🎉 Message handling completed:", message);
    // } catch (err) {
    //     console.warn("🔥 Message handling failed:", err);
    // }

    // const messagePromise = socketServer.waitForClientMessage(validatedParams.applicationID);
    // const timeoutPromise = new Promise(resolve => setTimeout(() => resolve("timeout"), 30000));  // 30s timeout
    // return snapshot ? captureAriaSnapshot(page, status) : { content: [{ type: 'text', text: status }] };
    // const message = await Promise.race([messagePromise, timeoutPromise]);
    // console.warn(`messagePromise resolved${message  + status}`)
    // await sleep(10000);
    // return { content: [{ type: 'text', text: "Step performed sucessfully" }] };
    // if (message === "completed" && snapshot && page) {
    // // if (snapshot && page) {
    //   // return { content: [{ type: 'text', text: "User has performed the action manually verfiry once before moving further" }] };
    //   console.warn(`messagePromise resolved${message  + status}bbshbadhabshdvh`)
    //   return { content: [{ type: 'text', text: "Step performed sucessfully" }] };
    //   // return captureAriaSnapshot(page, status);
    // }
    // validation
    // console.warn("🔥 tool output  handling failed:", error);
    return captureAriaSnapshot(page, `Unable to complete the current step. Please retry or use an alternative available tool.`);
    // return { content: [{ type: 'text', text:status }] };
    // return { content: [{ type: 'text', text: message === "timeout" ? "Step timed out" : "Step performed sucessfully" }] };
  }
}
}

export async function captureAriaSnapshot(page: playwright.Page, status: string = ''): Promise<ToolResult> {
  const snapshot = await page.locator('html').ariaSnapshot({ ref: true });
  // console.warn("in capture")
  return {
    content: [{ type: 'text', text: `${status ? `${status}\n` : ''}
- Page URL: ${page.url()}
- Page Title: ${await page.title()}
- Page Snapshot
\`\`\`yaml
${snapshot}
\`\`\`
`
    }],
  };
}

export function isStepValid(step: string, testSteps: string[]): boolean {
  return !testSteps.includes(step);
}

export function createWebSocketMessage(action:string= "", payload:string= "", from: string= "", to:string= "") {
  return {
    action: action,
    payload: payload,
    from: from,
    to: to
  };
}

export function sendWebSocketMessage(ws:any, action: string, payload: string, from: string="", to: string="") {
  const message = createWebSocketMessage(action, payload, from, to);
  ws.send(JSON.stringify(message));
  console.warn(`📤 Sent: ${JSON.stringify(message)}`);
  
}

export async function takeScreenshot(page: playwright.Page): Promise<Buffer | null> {
  try {
    const screenshotBuffer = await page.screenshot({ fullPage: false, animations: 'disabled' });
    return screenshotBuffer;
  } catch (error) {
    if (error instanceof Error && error.message.includes("page.screenshot: Target page, context or browser has been closed"))
      return null
    console.warn("Screenshot error:", error);
    const DEFAULT_IMAGE_BASE64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4//8/AwAI/AL+X07TxQAAAABJRU5ErkJggg==";
    const DEFAULT_IMAGE_BUFFER = Buffer.from(DEFAULT_IMAGE_BASE64, "base64");
    return DEFAULT_IMAGE_BUFFER;
  }
}

function cleanString(input: any): string {
  const str = String(input);
  if (str.includes('\x00')) {
    console.warn("Null byte detected and removed:", str);
  }
  return str.replace(/\x00/g, '');
}

export async function sendStepMessage(
  page: playwright.Page,
  validatedParams: any,
  script: string
): Promise<boolean> {
  const screenshotBuffer = await takeScreenshot(page);
  if (screenshotBuffer ===  null)
    return false
  else{
    const dataUri = screenshotBuffer
      ? `data:image/png;base64,${screenshotBuffer.toString('base64')}`
      : null;

    const existing = insertedStepMap.get(validatedParams.step);
    const step_message = {
      step: validatedParams.step,
      image: dataUri,
      is_updated_step: validatedParams.isUpdated,
      step_id: existing ? existing.index : insertedStepMap.size, 
      is_exist: existing ? true : false 
    };
    socketServer.sendTestCaseExecutionMessage(
      validatedParams.applicationID,
      JSON.stringify(step_message)
    );

    socketServer.sendExecutionMessage(validatedParams.applicationID, `📝 Inspection: ${validatedParams.inspection}`);
    socketServer.sendExecutionMessage(validatedParams.applicationID, `🧠 Action: ${validatedParams.action}`);
    socketServer.sendExecutionMessage(validatedParams.applicationID, `🎯 Next step: ${validatedParams.nextStep}`);

    if (existing) {
      // Step 1: Fetch existing script from DB
      // const fetchScriptQuery = `SELECT script FROM execution_steps WHERE step_id = $1`;
      const fetchScriptQuery = `
          SELECT script
          FROM ${EXECUTION_STEPS_TABLE}
          WHERE step_id = $1
        `;

      const { rows } = await pool.query(fetchScriptQuery, [existing.step_id]);
    
      const existingScript = rows[0]?.script || "";
      const appendedScript = existingScript + "\n" + cleanString(script);  // Append new script to existing
    
      // Step 2: Update query with the appended script
      // const updateQuery = `
      //   UPDATE execution_steps
      //   SET description = $1, screenshot_image = $2, inspection = $3, action = $4, next_step = $5, is_updated_step = $6, script = $7
      //   WHERE step_id = $8
      // `;
      const updateQuery = `
          UPDATE ${EXECUTION_STEPS_TABLE}
          SET description = $1,
              screenshot_image = $2,
              inspection = $3,
              action = $4,
              next_step = $5,
              is_updated_step = $6,
              script = $7
          WHERE step_id = $8
        `;

      const updateValues = [
        cleanString(validatedParams.step),
        screenshotBuffer,
        cleanString(`📝 Inspection: ${validatedParams.inspection}`),
        cleanString(`🧠 Action: ${validatedParams.action}`),
        cleanString(`🎯 Next step: ${validatedParams.nextStep}`),
        Boolean(step_message.is_updated_step),
        appendedScript,
        existing.step_id
      ];
    
      return pool.query(updateQuery, updateValues)
        .then(() => {
          console.warn(`Updated step: ${validatedParams.step}, step_id: ${existing.step_id}`);
          return true;
        })
        .catch(err => {
          console.warn("DB error (update):", err);
          return false;
        });
    } else {
      // const insertQuery = `
      //   INSERT INTO execution_steps 
      //   (execution_id, description, screenshot_image, inspection, action, next_step, is_updated_step, script)
      //   VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      //   RETURNING step_id
      // `;

      const insertQuery = `
          INSERT INTO ${EXECUTION_STEPS_TABLE}
          (execution_id, description, screenshot_image, inspection, action, next_step, is_updated_step, script)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
          RETURNING step_id
        `;


      const insertValues = [
        parseInt(validatedParams.executionId, 10),
        cleanString(validatedParams.step),  // <- sanitize this too
        screenshotBuffer,
        cleanString(`📝 Inspection: ${validatedParams.inspection}`),
        cleanString(`🧠 Action: ${validatedParams.action}`),
        cleanString(`🎯 Next step: ${validatedParams.nextStep}`),
        Boolean(step_message.is_updated_step),
        cleanString(script)  // <- also sanitize script
      ];
      return pool.query(insertQuery, insertValues)
        .then(res => {
          const step_id = res.rows[0].step_id;
          const index = insertedStepMap.size;

          insertedStepMap.set(validatedParams.step, { index, step_id });
          console.warn("Inserted Step Map:", Array.from(insertedStepMap.entries()));
          return true;
        })
        .catch(err => {
          console.warn("DB error (insert):", err);
          return false;
        });
    }
  }
}

export async function generateLocator(locator: playwright.Locator): Promise<string> {
  return (locator as any)._generateLocatorString();
}

function refLocator(page: playwright.Page, ref: string): playwright.Locator {
  return page.locator(`aria-ref=${ref}`);
}

export function buildTargetClosedError() : ToolResult {
  return {
    content: [
      {
        type: 'text',
        text: 'Target page, context or browser has been closed.',
      },
    ],
    isError: true as const,
  };
}
