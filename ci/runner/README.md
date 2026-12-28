# CI on our own machine

GitHub's machines cost money for a private repository. These containers do the same jobs on a Linux machine at home. They only open connections to GitHub; no port has to be opened in the router.

## What the machine needs

| Jobs at once | Cores | Memory | Disk |
|---|---|---|---|
| 2 | 4 | 12 GB | 40 GB |
| 4 | 8 | 16 to 24 GB | 50 GB |

On Proxmox make a virtual machine (not an LXC container) with Debian or Ubuntu Server and those numbers. Proxmox gives one core if you do not say otherwise, and with one core the containers do not start. The processor type `host` is the fastest.

Install Docker: https://docs.docker.com/engine/install/. `docker compose version` must say 2.18 or newer; what comes with an older Debian does not. If a command below says "permission denied", put `sudo` before it.

## Start

1. On the machine:

   ```
   mkdir -p ~/ci/token && cd ~/ci
   nano compose.yml
   ```

   On GitHub open the file `compose.yml` that stands beside this guide, press "Copy raw file", paste it into nano, and save with Ctrl+O, Enter, Ctrl+X.
2. Say how many jobs may run at once: the number from the table, here 2. Then start. The first time takes some minutes.

   ```
   echo RUNNERS=2 > .env
   docker compose up -d --build
   ```

   If it says "range of CPUs", the machine has fewer than two cores.
3. **Get a token:** on GitHub open the repository's Settings → Actions → Runners → New self-hosted runner → Linux. In the line with `./config.sh` copy only what stands after `--token`. It is good for an hour, and for all runners. Then `nano token/token`, paste it, save.
4. Within a minute the runners stand under Settings → Actions → Runners as "Idle". Then delete the token: `rm token/token`
5. On GitHub under Settings → Secrets and variables → Actions → Variables make a repository variable `CI_RUNNER` with the value `still-transmitting`. From now on every new run goes to the machine. Without the variable CI runs at GitHub again.

**Nothing in the list after two minutes?** `docker compose logs --tail 10` says why:

- "No token that I can read": the file is empty, has another name, or is in another folder.
- "GitHub did not take the token": the reason stands above it. Mostly the token is older than an hour or not complete: get a new one. It could also be the network.

## Later

First go to the folder: `cd ~/ci`

- **After a restart of the machine** the containers come back by themselves. If none is running, jobs wait, and fail after a day.
- **More or fewer at once:** change the number in `.env`, get a token (step 3) and run `docker compose up -d`, without `--build`. The runners that are there go on.
- **"The runner registration has been deleted" in the logs:** GitHub forgets a runner that was away for 14 days. Get a token (step 3), then make all runners anew: `docker compose up -d --build --force-recreate`. This breaks off jobs that are running.
- **When Playwright in `package.json` gets a new version:** copy the new `compose.yml`, then the same as in the line above. `docker image prune` frees the disk.
- **Old names in GitHub's list,** shown as "Offline", are containers that no longer exist. Remove them there.
- **To stop:** remove the variable `CI_RUNNER`, then `docker compose down`.

## Safety

A runner does whatever the code of a pull request says. This is only right while the repository is private and only people you trust can push to it.

- A job has no administrator rights, cannot use Docker, and sees no files of the machine except the folder `token`.
- It can reach your home network like any other program there.
- Each container keeps a login of its own at GitHub, with which it fetches jobs for this repository. A job could read it, and could leave something behind for the next job in the same container. If you doubt them, make all runners anew as above and remove the old names in GitHub's list: only that ends the old logins.
