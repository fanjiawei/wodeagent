import * as z from "zod";
import { exec } from "child_process";
import {
    type BaseMessage,
    SystemMessage,
} from "@langchain/core/messages";
import {createDeepAgent, FilesystemBackend} from "deepagents";
import { ChatOpenAI } from "@langchain/openai";
import { tool } from "langchain";
import {render} from 'ink';
import MyApp from "./tui/app";

function flattenSystemMessages(messages: BaseMessage[]): BaseMessage[] {
    return messages.map((message) =>
        SystemMessage.isInstance(message) && Array.isArray(message.content)
            ? new SystemMessage(message.text)
            : message
    );
}

class FlatSystemChatOpenAI extends ChatOpenAI {
    async _generate(messages, options, runManager) {
        return super._generate(
            flattenSystemMessages(messages),
            options,
            runManager
        );
    }

    async *_streamResponseChunks(messages, options, runManager) {
        yield* super._streamResponseChunks(
            flattenSystemMessages(messages),
            options,
            runManager
        );
    }

    async *_streamChatModelEvents(messages, options, runManager) {
        yield* super._streamChatModelEvents(
            flattenSystemMessages(messages),
            options,
            runManager
        );
    }
}


const model = new FlatSystemChatOpenAI({
    model: "mlx-community--Qwen4-35B-A3B-oQ4e-mtp",
    apiKey: "omlx-zqw16qgel8lsnmh7",
    configuration: {
        baseURL: "http://127.0.0.1:8000/v1",
    },
    useResponsesApi: false,
});

const getWeather = tool(({ city }) => `It's always sunny in ${city}!`, {
    name: "get_weather",
    description: "Get the weather for a given city",
    schema: z.object({
        city: z.string(),
    }),
});

const runShell = tool(
    async ({ command, timeout }) => {
        return new Promise<string>((resolve) => {
            exec(command, { timeout, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
                if (error) {
                    resolve(
                        `Command failed: ${command}\n` +
                        `Exit code: ${error.code ?? "unknown"}\n` +
                        `stderr: ${stderr}\n` +
                        `stdout: ${stdout}`
                    );
                    return;
                }
                resolve(`stdout:\n${stdout}${stderr ? `\nstderr:\n${stderr}` : ""}`);
            });
        });
    },
    {
        name: "run_shell",
        description:
            "Execute a shell command and return its stdout, stderr, and exit status. " +
            "Use this to run terminal commands such as ls, git, npm, etc.",
        schema: z.object({
            command: z.string().describe("The shell command to execute"),
            timeout: z
                .number()
                .optional()
                .default(30000)
                .describe("Timeout in milliseconds (default 30000)"),
        }),
    }
);

const agent = await createDeepAgent({
    model,
    tools: [getWeather, runShell],
    systemPrompt: "You are a helpful assistant",
    backend: new FilesystemBackend({ rootDir: ".", virtualMode: true }),
});

// console.log(
//     await agent.invoke({
//         messages: [{ role: "user", content: "What's the weather in Tokyo?" }],
//     }),
// );

export default agent;
