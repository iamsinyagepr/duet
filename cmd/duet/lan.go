package main

import (
	"fmt"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"sort"
	"strings"
	"sync"
)

// The site on a phone: "Run on mobile" in the overlay's bar asks for it, and
// only then is the dev site reachable from the local network, through a
// proxy on every interface in front of the dev server (which stays on
// localhost). The overlay isn't served there: the editor's server is on
// 127.0.0.1 only, so a phone gets the site and nothing that edits it.
type lanShare struct {
	once sync.Once
	port int
	err  error
}

// serveLAN starts the proxy, once, and answers with the addresses a phone
// on the same network can open.
func (e *editor) serveLAN(w http.ResponseWriter) {
	e.lan.once.Do(func() {
		target := &url.URL{Scheme: "http", Host: fmt.Sprintf("localhost:%d", e.sitePort)}
		proxy := &httputil.ReverseProxy{Rewrite: func(r *httputil.ProxyRequest) {
			// The dev server sees itself asked for, as on this computer.
			r.SetURL(target)
			r.SetXForwarded()
		}}
		var listener net.Listener
		for try := 1; try <= 20; try++ {
			listener, e.lan.err = net.Listen("tcp", fmt.Sprintf(":%d", e.sitePort+try))
			if e.lan.err == nil {
				break
			}
		}
		if e.lan.err != nil {
			return
		}
		e.lan.port = listener.Addr().(*net.TCPAddr).Port
		go http.Serve(listener, proxy)
		fmt.Printf("duet: the site is on your network too, on port %d (Run on mobile)\n", e.lan.port)
	})
	if e.lan.err != nil {
		problem(w, http.StatusInternalServerError, "The site couldn't be shared on the network: "+e.lan.err.Error())
		return
	}
	addresses := lanAddresses()
	urls := make([]string, len(addresses))
	for i, address := range addresses {
		urls[i] = fmt.Sprintf("http://%s:%d", address, e.lan.port)
	}
	reply(w, http.StatusOK, map[string]any{"urls": urls})
}

// lanAddresses are this computer's IPv4 addresses a phone could reach: a
// home network's (192.168.…) first, then other private ones, then the rest
// (a phone's hotspot often hands out 100.64.…, which isn't "private").
func lanAddresses() []string {
	var found []string
	interfaces, _ := net.Interfaces()
	for _, face := range interfaces {
		if face.Flags&net.FlagUp == 0 || face.Flags&net.FlagLoopback != 0 {
			continue
		}
		addresses, _ := face.Addrs()
		for _, address := range addresses {
			network, ok := address.(*net.IPNet)
			if !ok {
				continue
			}
			ip := network.IP.To4()
			if ip == nil || ip.IsLoopback() || ip.IsLinkLocalUnicast() {
				continue
			}
			found = append(found, ip.String())
		}
	}
	rank := func(address string) int {
		switch ip := net.ParseIP(address); {
		case strings.HasPrefix(address, "192.168."):
			return 0
		case ip.IsPrivate():
			return 1
		default:
			return 2
		}
	}
	sort.SliceStable(found, func(i, j int) bool { return rank(found[i]) < rank(found[j]) })
	return found
}
