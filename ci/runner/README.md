# CI on our own machine

GitHub's machines cost money for a private repository. These containers do the same jobs on a Linux machine at home. They only open connections to GitHub; no port has to be opened in the router.

## What the machine needs

| Jobs at once | Cores | Memory | Disk |
|---|---|---|---|
| 2 | 4 | 12 GB | 40 GB |
| 4 | 8 | 16 to 24 GB | 50 GB |

On Proxmox make a virtual machine (not an LXC container) with Debian or Ubuntu Server and those numbers. Proxmox gives one core if you do not say otherwise, and with one core the containers do not start. The processor type `host` is the fastest.

Install Docker: https://docs.docker.com/engine/install/. The version in Debian's own packages is too old. `docker compose version` must say 2.18 or newer. If a command below says "permission denied", put `sudo` before it.

## Start

1. On the machine:

   ```
   mkdir -p ci/token && cd ci
   nano compose.yml
   ```

   On GitHub open `ci/runner/compose.yml`, press "Copy raw file", paste it into nano, and save with Ctrl+O, Enter, Ctrl+X.
2. Say how many jobs may run at once, and start. The first time takes some minutes.

   ```
   echo RUNNERS=4 > .env
   docker compose up -d --build
   ```

3. **Get a token:** on GitHub open the repository's Settings → Actions → Runners → New self-hosted runner → Linux. In the line with `./config.sh` copy only what stands after `--token`. It is good for an hour, and for all runners. Then `nano token/token`, paste it, save.
4. Within a minute the runners stand in the list on that page as "Idle". Then delete the file `token/token`.
5. On GitHub under Settings → Secrets and variables → Actions → Variables make a repository variable `CI_RUNNER` with the value `still-transmitting`. From now on every new run goes to the machine. Without the variable CI runs at GitHub again.

**Nothing in the list after two minutes?** `docker compose logs --tail 5` says why:

- "No token that I can read": the file is empty, has another name, or is in another folder.
- "GitHub did not take the token": it is older than an hour or not complete. Get a new one.
- "range of CPUs": the machine has fewer than two cores.

## Later

- **After a restart of the machine** the containers come back by themselves. If none is running, jobs wait, and fail after a day.
- **More or fewer at once:** change the number in `.env`, get a token (step 3) and run `docker compose up -d`, without `--build`. The runners that are there go on.
- **"The runner registration has been deleted" in the logs:** GitHub forgets a runner that was away for 14 days. Get a token (step 3), then `docker compose up -d --force-recreate`.
- **When Playwright in `package.json` gets a new version:** copy the new `compose.yml`, get a token (step 3), then `docker compose up -d --build --force-recreate`. `docker image prune` frees the disk.
- **Old names in GitHub's list,** shown as "Offline", are containers that no longer exist. They can be removed there.
- **To stop:** remove the variable `CI_RUNNER`, then `docker compose down`.

## Safety

A runner does whatever the code of a pull request says. This is only right while the repository is private and only people you trust can push to it.

- A job has no administrator rights, cannot use Docker, and sees no files of the machine except the folder `token`.
- It can reach your home network like any other program there.
- Each container keeps a login of its own at GitHub, with which it fetches jobs for this repository, until you remove that runner on GitHub. A job could read it, and could leave something behind for the next job in the same container. A token and `docker compose up -d --force-recreate` make all of them anew.
