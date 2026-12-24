#!/usr/bin/env node
import {render} from 'ink';
import MyApp from './tui/App';

// ---- 全屏模式（类似 claude-code / codex）----
// \x1b[?1049h : 切换到备用屏幕缓冲区（alternate screen），效果等同于先清空整个终端，
//               应用独占整个屏幕；退出时原终端内容会自动恢复
process.stdout.write('\x1b[?1049h');
// \x1b[2J\x1b[H : 清空屏幕并把光标移到左上角（双保险）
process.stdout.write('\x1b[2J\x1b[H');

const cleanup = () => {
    // \x1b[?1049l : 离开备用屏幕缓冲区，恢复用户原来的终端画面
    process.stdout.write('\x1b[?1049l');
};

// 进程异常退出（如崩溃、Ctrl+C 强退）时也尽量恢复终端
process.once('exit', cleanup);

const {waitUntilExit, unmount} = render(<MyApp />, {exitOnCtrlC: true});

await waitUntilExit();

unmount();
process.removeListener('exit', cleanup);
cleanup();

console.log('App exited');