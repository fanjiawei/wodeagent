import {Box, Text} from 'ink';
import {useEffect, useRef, useState} from 'react';
import TextInput from 'ink-text-input';
import mainAgent from '../main-agent/mainAgent';
import {
    type BaseMessage,
    HumanMessage,
    mergeMessageRuns,
} from '@langchain/core/messages';

type ChatItem = {
    id: number;
    kind: 'user' | 'ai' | 'tool';
    label?: string;
    text: string;
    streaming?: boolean;
};

let nextId = 1;
const makeItem = (partial: Omit<ChatItem, 'id'>): ChatItem => ({
    id: nextId++,
    ...partial,
});

const MAX_HISTORY = 20;

const roleColor = (kind: ChatItem['kind']) => {
    switch (kind) {
        case 'user':
            return 'cyan';
        case 'tool':
            return 'gray';
        default:
            return 'white';
    }
};

const roleLabel = (item: ChatItem) => {
    switch (item.kind) {
        case 'user':
            return '[你]';
        case 'tool':
            return item.label ?? '[工具结果]';
        default:
            return '[助手]';
    }
};

const MessageRow = ({item}: {item: ChatItem}) => (
    <Box key={item.id} paddingLeft={2}>
        <Text color={roleColor(item.kind)} bold>
            {roleLabel(item)}
        </Text>
        <Text wrap="wrap">{item.text}</Text>
        {item.streaming ? <Text color="yellow">▌</Text> : null}
    </Box>
);

const MyApp = () => {
    const [items, setItems] = useState<ChatItem[]>([]);
    const [input, setInput] = useState('');
    const [busy, setBusy] = useState(false);

    // 保存多轮对话历史,让 agent 具备上下文记忆
    const historyRef = useRef<Array<BaseMessage>>([]);
    const activeRef = useRef(true);

    useEffect(() => {
        activeRef.current = true;
        return () => {
            activeRef.current = false;
        };
    }, []);

    const appendText = (id: number, delta: string) => {
        setItems(prev =>
            prev.map(item =>
                item.id === id ? {...item, text: item.text + delta} : item,
            ),
        );
    };

    // deepagents 的 stream 事件是嵌套数组 [chunk, metadata],且开启 subgraphs
    // 后外层还会再套一层数组,这里递归拍平取出所有 BaseMessage chunk
    const flattenChunks = (event: unknown, out: BaseMessage[]) => {
        if (Array.isArray(event)) {
            for (const item of event) {
                flattenChunks(item, out);
            }
            return;
        }
        if (typeof event === 'object' && event !== null) {
            const maybe = event as {type?: unknown};
            if (
                maybe.type === 'ai' ||
                maybe.type === 'tool' ||
                maybe.type === 'human' ||
                maybe.type === 'system'
            ) {
                out.push(event as BaseMessage);
            }
        }
    };

    const onSubmit = async (value: string) => {
        if (busy || !value.trim()) return;
        setInput('');
        setBusy(true);

        const humanMessage = new HumanMessage(value);
        historyRef.current.push(humanMessage);
        setItems(prev =>
            [...prev, makeItem({kind: 'user', text: value})].slice(-MAX_HISTORY),
        );

        // chunk.id -> UI 条目 id,用于把同一消息的增量 token 追加到同一条目
        const uiIdByMsgId = new Map<string, number>();
        let lastMsgId: string | undefined;
        // 本轮流式产出的 AI/工具 chunk,结束后合并写回历史
        const collected: BaseMessage[] = [];

        try {
            // 参照 deepagents 文档的流式用法: streamMode "messages" 逐 token 输出,
            // 有子代理时用 subgraphs: true 一并流式展示
            const stream = await mainAgent.stream(
                {messages: [humanMessage]},
                {streamMode: 'messages', subgraphs: true},
            );

            for await (const event of stream) {
                if (!activeRef.current) break;

                const chunks: BaseMessage[] = [];
                flattenChunks(event, chunks);

                for (const chunk of chunks) {
                    if (chunk.type === 'ai') {
                        const msgId = String(chunk.id ?? '');
                        if (msgId && msgId !== lastMsgId) {
                            // 新的 AI 消息:创建新条目
                            lastMsgId = msgId;
                            const uiId = makeItem({
                                kind: 'ai',
                                text: '',
                                streaming: true,
                            }).id;
                            uiIdByMsgId.set(msgId, uiId);
                            setItems(prev =>
                                [
                                    ...prev,
                                    {id: uiId, kind: 'ai' as const, text: '', streaming: true},
                                ].slice(-MAX_HISTORY),
                            );
                        }
                        const uiId = uiIdByMsgId.get(msgId);
                        const text = typeof chunk.content === 'string' ? chunk.content : '';
                        if (uiId !== undefined && text) {
                            appendText(uiId, text);
                        }
                        // 收集本轮 AI chunk(含 tool_calls 分片),流结束后合并回历史
                        collected.push(chunk);
                    } else if (chunk.type === 'tool') {
                        lastMsgId = undefined;
                        collected.push(chunk);
                        const content =
                            typeof chunk.content === 'string'
                                ? chunk.content
                                : JSON.stringify(chunk.content);
                        setItems(prev =>
                            [
                                ...prev,
                                makeItem({
                                    kind: 'tool',
                                    label: `[工具${chunk.name ? ` ${chunk.name}` : ''}结果]`,
                                    text: content,
                                }),
                            ].slice(-MAX_HISTORY),
                        );
                    }
                }
            }

            // 流结束后,把本轮完整回复合并写回历史,供下一轮对话使用。
            // 用户消息已在提交时入列,这里只追加本轮 AI/工具消息;
            // mergeMessageRuns 负责合并 AI 增量 chunk 和 tool_call 分片
            historyRef.current.push(...mergeMessageRuns(collected));
        } catch (error) {
            setItems(prev =>
                [
                    ...prev,
                    makeItem({
                        kind: 'tool',
                        label: '[错误]',
                        text: error instanceof Error ? error.message : String(error),
                    }),
                ].slice(-MAX_HISTORY),
            );
        } finally {
            setItems(prev =>
                prev.map(item =>
                    item.streaming ? {...item, streaming: false} : item,
                ),
            );
            setBusy(false);
        }
    };

    return (
        <Box flexDirection="column" height={process.stdout.rows ?? 24} width="100%">
            <Box flexDirection="column" flexGrow={1} overflowY="hidden">
                {items.map(item => (
                    <MessageRow key={item.id} item={item} />
                ))}
                {busy ? <Text color="yellow">… 思考中</Text> : null}
            </Box>
            <Box width="100%" borderStyle="single">
                <Text dimColor>{'> '}</Text>
                <TextInput
                    value={input}
                    onChange={setInput}
                    showCursor={true}
                    placeholder={busy ? '等待回复中…' : '请输入'}
                    onSubmit={onSubmit}
                />
            </Box>
        </Box>
    );
};

export default MyApp;
