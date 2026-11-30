package main

// Asking questions. In a terminal a list is an arrow-key menu; with piped input every question
// is a plain line, so the program can also be driven by a script.

import (
	"bufio"
	"fmt"
	"os"
	"strings"

	"golang.org/x/term"
)

const nothingChanged = "Nothing was changed."

// stop ends a task with a message for the person and an exit code. An empty message means a
// program we ran has already said what went wrong.
type stop struct {
	message string
	code    int
}

func (s *stop) Error() string { return s.message }

func stopf(format string, args ...any) error {
	return &stop{message: fmt.Sprintf(format, args...), code: 1}
}

func cancelled() error { return stopf("Cancelled. %s", nothingChanged) }

// One reader for every line question, so piped answers are not lost between questions.
var stdin = bufio.NewReader(os.Stdin)

func interactive() bool {
	return term.IsTerminal(int(os.Stdin.Fd())) && term.IsTerminal(int(os.Stdout.Fd()))
}

// ask reads one line. It comes back empty at the end of input, which every question treats
// as "no" or "nothing".
func ask(question string) string {
	fmt.Printf("%s: ", question)
	line, _ := stdin.ReadString('\n')
	if !interactive() {
		// Piped input is not echoed; show it so the output reads like a session
		fmt.Println(strings.TrimSpace(line))
	}
	return strings.TrimSpace(line)
}

// needed is the environment's answer, or the person's; it stops when neither gives one.
func needed(envName, question, what string) (string, error) {
	value := env(envName)
	if value == "" {
		value = ask(question)
	}
	if value == "" {
		return "", stopf("%s is needed. %s", what, nothingChanged)
	}
	return value, nil
}

// confirm is a yes/no question, no by default. skipEnv (YES or LIVE) set to 1 answers yes.
func confirm(question, skipEnv string) error {
	if env(skipEnv) == "1" {
		return nil
	}
	if !isYes(ask(question + " [y/N]")) {
		return cancelled()
	}
	return nil
}

// extras is what a list offers besides its options.
type extras struct {
	// blank is a first entry that answers with nothing, such as "use the one in .env.local"
	blank string
	// other is a last entry that asks for typed text instead, such as "Type another name"
	other string
}

// choose returns one of options, typed text, or "" for the blank entry.
func choose(question string, options []string, x extras) (string, error) {
	if !interactive() {
		if strings.HasSuffix(question, "?") {
			fmt.Println(question)
		} else {
			fmt.Printf("%s:\n", question)
		}
		for i, option := range options {
			fmt.Printf("  %d) %s\n", i+1, option)
		}
		hint := "Number"
		if x.blank != "" {
			hint = "Number or text, Enter to " + x.blank
		} else if x.other != "" {
			hint = "Number or text"
		}
		return resolveChoice(ask(hint), options), nil
	}

	items := []string{}
	if x.blank != "" {
		items = append(items, "("+x.blank+")")
	}
	items = append(items, options...)
	if x.other != "" {
		items = append(items, x.other+"…")
	}
	index, err := selectMenu(question, items)
	if err != nil {
		return "", err
	}
	switch {
	case x.blank != "" && index == 0:
		fmt.Printf("%s: %s\n", question, x.blank)
		return "", nil
	case x.other != "" && index == len(items)-1:
		return ask(x.other), nil
	}
	fmt.Printf("%s: %s\n", question, items[index])
	return items[index], nil
}

// selectMenu shows items as a list moved through with the arrow keys (or j and k) and picked
// with Enter. Esc, q and Ctrl-C cancel. It erases itself afterwards; the caller prints the pick.
func selectMenu(question string, items []string) (int, error) {
	fd := int(os.Stdin.Fd())
	before, err := term.MakeRaw(fd)
	if err != nil {
		return 0, stopf("Could not read keys from the terminal: %v. %s", err, nothingChanged)
	}
	const hideCursor, showCursor, clearLine = "\x1b[?25l", "\x1b[?25h", "\x1b[2K"
	fmt.Print(hideCursor)
	lines := len(items) + 1
	erase := func() {
		// Back to the first line of the menu, clearing every line on the way down and back up
		fmt.Printf("\x1b[%dA", lines)
		for range lines {
			fmt.Print(clearLine + "\r\n")
		}
		fmt.Printf("\x1b[%dA\r", lines)
	}
	restore := func() {
		erase()
		fmt.Print(showCursor)
		_ = term.Restore(fd, before)
	}

	at := 0
	draw := func(first bool) {
		if !first {
			fmt.Printf("\x1b[%dA", lines)
		}
		fmt.Printf("%s\r%s  \x1b[2m(arrows, Enter to pick, Esc to cancel)\x1b[0m\r\n", clearLine, question)
		for i, item := range items {
			if i == at {
				fmt.Printf("%s\r\x1b[36m> %s\x1b[0m\r\n", clearLine, item)
			} else {
				fmt.Printf("%s\r  %s\r\n", clearLine, item)
			}
		}
	}
	draw(true)

	key := make([]byte, 8)
	for {
		n, err := os.Stdin.Read(key)
		if err != nil || n == 0 {
			restore()
			return 0, cancelled()
		}
		switch k := string(key[:n]); k {
		case "\x1b[A", "\x1bOA", "k":
			at = (at + len(items) - 1) % len(items)
		case "\x1b[B", "\x1bOB", "j", "\t":
			at = (at + 1) % len(items)
		case "\r", "\n":
			restore()
			return at, nil
		case "\x1b", "q", "\x03", "\x04":
			restore()
			return 0, cancelled()
		default:
			// A digit jumps to that entry
			if n == 1 && key[0] >= '1' && int(key[0]-'0') <= len(items) {
				at = int(key[0]-'0') - 1
			}
		}
		draw(false)
	}
}
