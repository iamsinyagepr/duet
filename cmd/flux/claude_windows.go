package main

import (
	"os/exec"
	"syscall"
)

// hideWindow runs Claude Code without a console window: its output comes to the editor.
func hideWindow(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x08000000}
}
