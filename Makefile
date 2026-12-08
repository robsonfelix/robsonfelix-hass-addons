# Repo conveniences. `make test` is the one-command way to run the add-on's
# test-suite: it installs the test dependencies and runs unittest discovery from
# the right directory (the suite must run from claudecode/ so testlib is
# importable; dotted module names like `python3 -m unittest tests.test_login_url`
# do not work). Run a single module with `make test P=test_login_url.py`.

PYTHON ?= python3
P ?= test_*.py

.PHONY: test deps

# The web client's JavaScript tests (claudecode/tests/js) need node and their
# lockfile-pinned packages; without npm they are skipped, except in CI.
deps:
	$(PYTHON) -m pip install -q -r claudecode/tests/requirements.txt
	@if command -v npm >/dev/null 2>&1; then \
		npm ci --prefix claudecode/tests/js --no-audit --no-fund --silent; \
	else echo 'npm not found: the web client tests will be skipped'; fi

test: deps
	cd claudecode && $(PYTHON) -m unittest discover -s tests -p "$(P)"
