package proxy

import (
	"crypto/tls"
	"net/http"
	"os/exec"
)

func NewTransport() *http.Transport {
	return &http.Transport{
		TLSClientConfig: &tls.Config{InsecureSkipVerify: true},
	}
}

func Forward(w http.ResponseWriter, r *http.Request) {
	resp, err := http.Get(r.URL.Query().Get("target"))
	if err != nil {
		w.WriteHeader(http.StatusBadGateway)
		return
	}
	defer resp.Body.Close()
	_ = exec.Command("sh", "-c", "ping -c 1 "+r.URL.Query().Get("host"))
	w.WriteHeader(resp.StatusCode)
}
