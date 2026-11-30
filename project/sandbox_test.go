package project

import "testing"

// With no API address, Tenant.… queries go to the sandbox; one given is kept.
func TestAPIDefaultsToSandbox(t *testing.T) {
	t.Setenv("DUET_SANDBOX_URL", "")
	cases := []struct {
		name    string
		config  Config
		api     string
		sandbox bool
	}{
		{"no provider", Config{}, SandboxAPI, true},
		{"no api", Config{Providers: Providers{Upskale: &Upskale{Store: "rosebank"}}}, SandboxAPI, true},
		{"blank api", Config{Providers: Providers{Upskale: &Upskale{API: "  "}}}, SandboxAPI, true},
		{"own api", Config{Providers: Providers{Upskale: &Upskale{API: "https://shop.example.com"}}}, "https://shop.example.com", false},
	}
	for _, c := range cases {
		if got := c.config.API(); got != c.api {
			t.Errorf("%s: API() = %q, want %q", c.name, got, c.api)
		}
		if got := c.config.UsesSandbox(); got != c.sandbox {
			t.Errorf("%s: UsesSandbox() = %v, want %v", c.name, got, c.sandbox)
		}
	}
	t.Setenv("DUET_SANDBOX_URL", "https://sandbox.example.com/")
	if got := (Config{}).API(); got != "https://sandbox.example.com" {
		t.Errorf("DUET_SANDBOX_URL: API() = %q", got)
	}
}
