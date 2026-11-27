package cdsl

import "testing"

func TestRenameSource(t *testing.T) {
	cases := map[string]string{
		`Button(onTap: SavePreviewAddress())`:                                  `Button(onTap: SaveAddress())`,
		`Actions(actions: [SignOutPreviewCustomer(), ResetPreviewPassword()])`: `Actions(actions: [SignOut(), ResetPassword()])`,
		`Text(child: "SavePreviewAddress()")`:                                  `Text(child: "SavePreviewAddress()")`,
		"// SavePreviewAddress()\nText(child: x)":                              "// SavePreviewAddress()\nText(child: x)",
		`Text(child: "${a("SavePreviewAddress(")}")`:                           `Text(child: "${a("SavePreviewAddress(")}")`,
		`Text(child: options.SavePreviewAddress)`:                              `Text(child: options.SavePreviewAddress)`,
		`SubmitExampleOrder(deliveryFee: 2)`:                                   `SubmitExampleOrder(deliveryFee: 2)`,
	}
	for in, want := range cases {
		if got := RenameSource(in); got != want {
			t.Errorf("RenameSource(%q) = %q, want %q", in, got, want)
		}
	}
}
