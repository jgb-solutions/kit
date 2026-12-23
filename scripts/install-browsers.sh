#!/usr/bin/env bash
# The browsers for the tests, on GitHub's machines. Their own copy of Ubuntu's packages (Azure's) is sometimes very slow
# or stops answering: after 2 minutes the step starts again from Ubuntu's main server, keeping what it already downloaded.
set -u
printf 'Acquire::http::Timeout "20";\nAcquire::https::Timeout "20";\nAcquire::Retries "3";\nDPkg::Lock::Timeout "60";\n' |
  sudo tee /etc/apt/apt.conf.d/99-browsers >/dev/null

install() { timeout "$1" bunx playwright install --with-deps chromium firefox webkit; }

install "${FIRST_TRY:-120}" && exit 0
echo '::warning::Installing the browsers took too long or failed: trying again from the main server.'
# `timeout` stops Playwright, not the apt-get it started as root, which keeps the package system locked.
sudo pkill -x apt-get
for _ in $(seq 30); do pgrep -x 'apt-get|dpkg' >/dev/null || break; sleep 1; done
sudo dpkg --configure -a
echo 'http://archive.ubuntu.com/ubuntu/' | sudo tee /etc/apt/apt-mirrors.txt >/dev/null
install 420
