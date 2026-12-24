#!/usr/bin/env python3
"""
shell_tool.py - 一个可以执行 shell 命令的工具

用法:
    python3 shell_tool.py <command> [args...]
    python3 shell_tool.py --timeout 10 ls -la

功能:
    - 执行任意 shell 命令并返回 stdout/stderr/退出码
    - 可设置超时时间
    - 可选的命令黑名单拦截
"""

import argparse
import subprocess
import shlex
import sys
import os

# 危险命令黑名单(简单防护,可按需扩展)
BLACKLIST = {"rm -rf /", "mkfs", "dd if=", ":(){", "shutdown", "reboot"}


def run_shell(command: str, timeout: int = 30, cwd: str = None) -> dict:
    """执行一条 shell 命令,返回结构化结果"""
    # 黑名单检查
    for bad in BLACKLIST:
        if bad in command:
            return {
                "success": False,
                "stdout": "",
                "stderr": f"[安全拦截] 命令包含危险模式: {bad!r}",
                "exit_code": -1,
            }

    try:
        result = subprocess.run(
            command,
            shell=True,
            capture_output=True,
            text=True,
            timeout=timeout,
            cwd=cwd or os.getcwd(),
            env={**os.environ, "LANG": "C.UTF-8"},
        )
        return {
            "success": result.returncode == 0,
            "stdout": result.stdout,
            "stderr": result.stderr,
            "exit_code": result.returncode,
        }
    except subprocess.TimeoutExpired:
        return {
            "success": False,
            "stdout": "",
            "stderr": f"[超时] 命令超过 {timeout} 秒未完成",
            "exit_code": -1,
        }
    except Exception as e:
        return {
            "success": False,
            "stdout": "",
            "stderr": f"[错误] {e}",
            "exit_code": -1,
        }


def main():
    parser = argparse.ArgumentParser(description="执行 shell 命令的工具")
    parser.add_argument("--timeout", type=int, default=30, help="超时秒数(默认 30)")
    parser.add_argument("--cwd", type=str, default=None, help="工作目录")
    parser.add_argument("--json", action="store_true", help="以 JSON 格式输出结果")
    parser.add_argument("command", nargs=argparse.REMAINDER, help="要执行的命令")
    args = parser.parse_args()

    if not args.command:
        parser.print_help()
        sys.exit(1)

    command = " ".join(args.command)
    result = run_shell(command, timeout=args.timeout, cwd=args.cwd)

    if args.json:
        import json
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        if result["stdout"]:
            print(result["stdout"], end="")
        if result["stderr"]:
            print(result["stderr"], file=sys.stderr, end="")
        sys.exit(result["exit_code"])


if __name__ == "__main__":
    main()
