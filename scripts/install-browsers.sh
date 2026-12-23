#!/usr/bin/env bash
# The browsers for the tests, on GitHub's machines. Ubuntu's package server sometimes stops answering in the middle
# of a download: apt gives up on a silent connection after 20 seconds and asks again, and the whole step gets a second try.
set -u
printf 'Acquire::http::Timeout "20";\nAcquire::https::Timeout "20";\nAcquire::Retries "3";\nDPkg::Lock::Timeout "60";\n' |
  sudo tee /etc/apt/apt.conf.d/99-browsers >/dev/null

for try in 1 2; do
  timeout 240 bunx playwright install --with-deps chromium firefox webkit && exit 0
  echo "::warning::Installing the browsers failed (try $try)."
  # `timeout` stops Playwright, not the apt-get it started as root, which keeps the package system locked.
  sudo pkill -x apt-get
  for _ in $(seq 30); do pgrep -x 'apt-get|dpkg' >/dev/null || break; sleep 1; done
  sudo dpkg --configure -a
done
exit 1
