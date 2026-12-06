package main

import (
	"bufio"
	"errors"
	"flag"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/iamsinyagepr/duet/project"
)

// Duet Studio's desktop release (.github/workflows/studio-desktop.yml): its
// Velopack pack id and exe keep the names from when it was Upskale Studio.
const (
	studioPackID     = "UpskaleStudio"
	studioExe        = "upskale-studio.exe"
	studioInstallURL = "https://github.com/iamsinyagepr/studio-desktop/releases/latest/download/UpskaleStudio-win-Setup.exe"
	studioWebURL     = "https://duet.upskalelabs.dev/studio/app/"
)

// duet studio opens the project in Duet Studio, the desktop app, offering to
// install it first when it isn't. Where there's no desktop release (or with
// --web) it opens Studio's web app instead.
//
//	duet studio [dir]       the project around dir (default: here)
//	duet studio --yes       install without asking
//	duet studio --web       the web app, in the browser
func runStudio(args []string) error {
	flags := flag.NewFlagSet("studio", flag.ExitOnError)
	yes := flags.Bool("yes", false, "install Duet Studio without asking, if it isn't installed")
	web := flags.Bool("web", false, "open Studio's web app in the browser instead of the desktop app")
	flags.Parse(flagsAnywhere(args))

	dir := "."
	if flags.NArg() > 0 {
		dir = flags.Arg(0)
	}
	dir, err := filepath.Abs(dir)
	if err != nil {
		return err
	}
	root, err := project.Find(dir)
	if err != nil {
		root = dir // not in a project: open the folder itself
	}

	if *web || runtime.GOOS != "windows" {
		if !*web {
			fmt.Println("duet: Duet Studio's desktop app is Windows-only for now: opening its web app.")
		}
		fmt.Printf("duet: in Studio, choose Open folder → %s\n", root)
		return openBrowser(studioWebURL)
	}

	exe := findStudio()
	if exe == "" {
		if exe, err = installStudio(*yes); err != nil {
			return err
		}
	}
	cmd := exec.Command(exe, root)
	cmd.Dir = root
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("starting Duet Studio: %w", err)
	}
	_ = cmd.Process.Release()
	fmt.Printf("duet: opened %s in Duet Studio\n", root)
	return nil
}

// findStudio is Duet Studio's desktop app on this computer, or "": where
// DUET_STUDIO says, then where Velopack's Setup.exe installs it.
func findStudio() string {
	if p := os.Getenv("DUET_STUDIO"); p != "" && fileExists(p) {
		return p
	}
	if local := os.Getenv("LOCALAPPDATA"); local != "" {
		for _, p := range []string{
			filepath.Join(local, studioPackID, studioExe),            // Velopack's stub: always the current version
			filepath.Join(local, studioPackID, "current", studioExe), // the app itself
		} {
			if fileExists(p) {
				return p
			}
		}
	}
	return ""
}

// installStudio asks (unless yes), downloads Studio's Setup.exe and runs it,
// then finds the app it installed.
func installStudio(yes bool) (string, error) {
	if !yes {
		if !interactive() {
			return "", fmt.Errorf("Duet Studio isn't installed: run duet studio --yes to install it, or get it from %s", studioInstallURL)
		}
		fmt.Print("Duet Studio isn't installed. Download and install it now? [y/N] ")
		answer, _ := bufio.NewReader(os.Stdin).ReadString('\n')
		if a := strings.ToLower(strings.TrimSpace(answer)); a != "y" && a != "yes" {
			return "", fmt.Errorf("not installed: get Duet Studio from %s", studioInstallURL)
		}
	}
	tmp, err := os.MkdirTemp("", "duet-studio-setup-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(tmp)
	setup := filepath.Join(tmp, "DuetStudio-Setup.exe")
	fmt.Println("duet: downloading Duet Studio…")
	if err := download(studioInstallURL, setup); err != nil {
		return "", fmt.Errorf("downloading Duet Studio: %w", err)
	}
	fmt.Println("duet: installing Duet Studio…")
	cmd := exec.Command(setup, "--silent")
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	if err := cmd.Run(); err != nil {
		return "", fmt.Errorf("installing Duet Studio: %w", err)
	}
	exe := findStudio()
	if exe == "" {
		return "", fmt.Errorf("Duet Studio's installer finished, but the app isn't where it should be (%s): set DUET_STUDIO to its path", filepath.Join(os.Getenv("LOCALAPPDATA"), studioPackID))
	}
	return exe, nil
}

func download(url, to string) error {
	res, err := http.Get(url)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("%s: %s", url, res.Status)
	}
	f, err := os.Create(to)
	if err != nil {
		return err
	}
	if _, err := io.Copy(f, res.Body); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}

// interactive is whether stdin is a terminal someone can answer from.
func interactive() bool {
	st, err := os.Stdin.Stat()
	return err == nil && st.Mode()&os.ModeCharDevice != 0
}

func openBrowser(url string) error {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	case "darwin":
		cmd = exec.Command("open", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	if err := cmd.Start(); err != nil {
		return errors.New("couldn't open a browser: go to " + url)
	}
	return nil
}
