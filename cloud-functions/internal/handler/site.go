package handler

import (
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"strings"

	"golang.org/x/text/language"
)

// Site serves only the built files. No filesystem listings or fallback to the
// homepage for unknown paths (in particular, failed API requests).
type Site struct{ root http.Dir }

func NewSite(root string) (*Site, error) {
	if root == "" {
		return nil, fmt.Errorf("empty static directory")
	}
	for _, name := range []string{"index.html", "404.html", "en/index.html", "mcp/index.html"} {
		if info, err := fs.Stat(os.DirFS(root), name); err != nil || !info.Mode().IsRegular() {
			return nil, fmt.Errorf("missing %s in static directory", name)
		}
	}
	return &Site{root: http.Dir(root)}, nil
}

func redirect(w http.ResponseWriter, r *http.Request, to string, code int) {
	u := *r.URL
	u.Path = to
	u.RawPath = ""
	http.Redirect(w, r, u.RequestURI(), code)
}

func (s *Site) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	p := r.URL.Path
	if p == "/api" || strings.HasPrefix(p, "/api/") {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		io.WriteString(w, "{\"error\":\"not found\"}")
		return
	}
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if strings.Contains(p, "\\") || strings.Contains(p, "/.") || strings.Contains(p, "//") {
		s.notFound(w, r)
		return
	}
	if p == "/" {
		w.Header().Set("Vary", "Accept-Language")
		tags, _, _ := language.ParseAcceptLanguage(r.Header.Get("Accept-Language"))
		if len(tags) > 0 {
			if base, _ := tags[0].Base(); base.String() == "en" && tags[0] != language.Und {
				redirect(w, r, "/en/", http.StatusFound)
				return
			}
		}
	}
	for _, prefix := range []string{"/guide", "/demo"} {
		if p == prefix || strings.HasPrefix(p, prefix+"/") {
			redirect(w, r, "/zh"+p, http.StatusMovedPermanently)
			return
		}
	}
	cache := "no-cache"
	if p == "/mcp" || strings.HasPrefix(p, "/mcp/") {
		p = "/mcp/index.html"
		cache = "public, max-age=86400"
	} else if strings.HasSuffix(p, "/index.html") {
		redirect(w, r, strings.TrimSuffix(p, "index.html"), http.StatusMovedPermanently)
		return
	} else if strings.HasPrefix(p, "/assets/") {
		// Vite also copies fixed-name WASM and shared libraries here.
		cache = "public, max-age=3600"
		if ext := path.Ext(p); (ext == ".js" || ext == ".css") && strings.Count(path.Base(p), ".") >= 2 {
			cache = "public, max-age=31536000, immutable"
		}
	}
	if strings.HasSuffix(p, "/") {
		p += "index.html"
	}
	f, err := s.root.Open(p)
	if err != nil && path.Ext(p) == "" {
		f, err = s.root.Open(p + ".html")
	}
	if err != nil {
		s.notFound(w, r)
		return
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil {
		s.notFound(w, r)
		return
	}
	if info.IsDir() {
		if idx, e := s.root.Open(p + "/index.html"); e == nil {
			idx.Close()
			redirect(w, r, p+"/", http.StatusMovedPermanently)
			return
		}
		s.notFound(w, r)
		return
	}
	if !info.Mode().IsRegular() {
		s.notFound(w, r)
		return
	}
	w.Header().Set("Cache-Control", cache)
	switch path.Ext(info.Name()) {
	case ".wasm":
		w.Header().Set("Content-Type", "application/wasm")
	case ".so":
		w.Header().Set("Content-Type", "application/octet-stream")
	case ".xml":
		w.Header().Set("Content-Type", "application/xml; charset=utf-8")
	}
	http.ServeContent(w, r, info.Name(), info.ModTime(), f)
}

func (s *Site) notFound(w http.ResponseWriter, r *http.Request) {
	f, err := s.root.Open("/404.html")
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer f.Close()
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	w.WriteHeader(http.StatusNotFound)
	if r.Method != http.MethodHead {
		io.Copy(w, f)
	}
}
