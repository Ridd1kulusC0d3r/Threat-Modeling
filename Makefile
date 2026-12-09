.PHONY: validate test build check links stats site serve e2e lab ingest

validate:
	python3 scripts/validate.py

test:
	python3 -m unittest discover -s tests -v

build:
	python3 scripts/build_readme.py
	python3 scripts/build_site.py

# the Explorer lives in site/; data.js is generated from data/*.json
site:
	python3 scripts/build_site.py

serve: site
	@echo "Explorer em http://localhost:8000"
	python3 -m http.server 8000 --directory site

# real-browser check of the Explorer (needs Playwright; not part of `make check`)
e2e: site
	node tests/e2e/explorer.js

# everything CI runs, in one command
check: validate test lab
	python3 scripts/build_readme.py --check
	python3 scripts/build_site.py --check

links:
	python3 scripts/check_links.py

stats:
	python3 scripts/query.py stats

# run detection rules against the synthetic fixtures in lab/
lab:
	python3 scripts/lab.py run

# suggest candidates from the feeds repo OPML (report only): make ingest OPML=../feeds/feeds.opml
ingest:
	python3 scripts/ingest_feeds.py $(OPML)
