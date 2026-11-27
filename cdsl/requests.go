package cdsl

import "sort"

// RequestNumber is a Request's number in its file: the first written is 1,
// the next 2, in the order they're written (dartCompiler.ts's
// requestNumber). With the file's document id it names the Request
// ("contact:2") for the website's server and the apps that send it there;
// unlike its offset, it stays the same as the file is edited around it.
func RequestNumber(root, node *Expr) int {
	var at []int
	var walk func(e *Expr)
	walk = func(e *Expr) {
		if e == nil {
			return
		}
		if e.IsCall("Request") {
			at = append(at, e.From)
		}
		for _, child := range Children(e) {
			walk(child)
		}
	}
	walk(root)
	sort.Ints(at)
	number := 0
	for i, from := range at {
		if i > 0 && from == at[i-1] {
			continue
		}
		number++
		if from == node.From {
			return number
		}
	}
	return 0
}
