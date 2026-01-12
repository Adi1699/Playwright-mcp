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

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv'
import {Pool} from "pg"

import { Context } from './context';
import type { Tool } from './tools/tool';
import type { Resource } from './resources/resource';
import type { LaunchOptions, Page } from 'playwright';
import { createSocketClient } from "./services/socketservice";


export const socketServer= createSocketClient(`http://${process.env.HOST as string}:${process.env.PORT as string}`);

dotenv.config(); 

export const pool = new Pool({
  user: process.env.DB_USER as string,     
  host: process.env.DB_HOST as string,
  database: process.env.DB_NAME as string,
  password: process.env.DB_PASSWORD as string,
  port: process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : 5432,
});

pool.connect()
  .then(() => console.warn(`Connected to PostgreSQL at ${process.env.DB_HOST}`))
  .catch((err: { stack: any; }) => console.error('Connection error', err.stack));

let page: Page;
let insertedStepMap = new Map<string, { index: number, step_id: number }>();

export function createServerWithTools(name: string, version: string, tools: Tool[], resources: Resource[], launchOption?: LaunchOptions): Server {
  const context = new Context(launchOption);
  insertedStepMap.clear();
  const server = new Server({ name, version }, {
    capabilities: {
      tools: {},
      resources: {},
    }
  });

  const testcaseId = process.env.TESTCASE_ID;
  const executionId = process.env.EXECUTION_ID;
  const outputDir = process.env.VIDEO_INPUT_DIRECTORY;

  if (!outputDir || !testcaseId || !executionId) {
    throw new Error("Missing required environment variables.");
  }

  const outputFile = path.join(outputDir, `${testcaseId}_${executionId}.txt`);
  
  let running = true;

  async function screenshotLoop() {
    while (running) {
      try {
        page = await context.ensurePage();
        if (!page) {
          running = false;
          break;
        }

        const screenshotBuffer = await page.screenshot({ type: 'jpeg', quality: 80, timeout: 0 });
        const base64Image = screenshotBuffer.toString('base64');
        const dataUri = `data:image/jpeg;base64,${base64Image}`;
        fs.appendFileSync(outputFile, dataUri + '\n');

        socketServer.sendliveFrames(process.env.APPLICATION_ID as string, base64Image);

        await new Promise(resolve => setTimeout(resolve, 250));
      } catch (err) {
        console.error("❌ Screenshot error:", err);

        const errMsg = err instanceof Error ? err.message : String(err);

        if (
          errMsg.includes("Target page, context or browser has been closed") ||
          errMsg.includes("connect ECONNREFUSED") ||
          errMsg.includes("Target crashed")
        ) {
          running = false;
          console.error("📢 Screenshot loop stopped: browser/page closed or crashed.");
          break;
        }
      }
    }
  }

  screenshotLoop();

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools: tools.map(tool => tool.schema) };
  });

  server.setRequestHandler(ListResourcesRequestSchema, async () => {
    return { resources: resources.map(resource => resource.schema) };
  });

  server.setRequestHandler(CallToolRequestSchema, async request => {
    const tool = tools.find(tool => tool.schema.name === request.params.name);
    if (!tool) {
      return {
        content: [{ type: 'text', text: `Tool "${request.params.name}" not found` }],
        isError: true,
      };
    }

    try {
      const result = await tool.handle(context, request.params.arguments);
      return result;
    } catch (error) {
      return {
        content: [{ type: 'text', text: String(error) }],
        isError: true,
      };
    }
  });

  server.setRequestHandler(ReadResourceRequestSchema, async request => {
    const resource = resources.find(resource => resource.schema.uri === request.params.uri);
    if (!resource)
      return { contents: [] };

    const contents = await resource.read(context, request.params.uri);
    return { contents };
  });

  server.close = async () => {
    await server.close();
    await context.close();
  };
  
  return server;
}
export { page, insertedStepMap};