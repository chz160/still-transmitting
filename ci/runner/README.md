# CI on our own machine

GitHub's machines cost money for a private repository. These containers do the same jobs on a Linux machine at home. They only open connections to GitHub; no port has to be opened in the router.

**What the machine needs:** Docker with Compose, about 15 GB of disk, and for each job that runs at once 2 cores and up to 6 GB of memory. On Proxmox use a small Linux VM. Four at once is a good number, seven is the most that helps.

## Start

1. Copy `compose.yml` into an empty folder on the machine, and beside it make

   ```
   mkdir token
   echo RUNNERS=4 > .env
   docker compose up -d --build
   ```

2. On GitHub open the repository's Settings → Actions → Runners → New self-hosted runner → Linux. Copy only the token from the line with `./config.sh`. It is good for an hour.
3. Within that hour: `nano token/token`, paste it, save. After half a minute the runners are in the list on that page, as "Idle". Then the file can go.
4. On GitHub under Settings → Secrets and variables → Actions → Variables make a repository variable `CI_RUNNER` with the value `still-transmitting`. From now on every new run goes to the machine. Without the variable CI runs at GitHub again.

## Later

- The containers come back by themselves after a restart of the machine. If none is running, jobs wait, and fail after a day.
- **More or fewer:** change `.env`, then steps 1 (last line) to 3. Runners that are there already keep their place.
- **When Playwright in `package.json` gets a new version,** change it in `compose.yml` too, then steps 1 to 3 again, with `docker compose down` first. The old ones stay in the list on GitHub as "Offline" until somebody removes them there.
- **To stop:** `docker compose down`, and remove the variable `CI_RUNNER`.

## Safety

A runner does whatever the code of a pull request says, so this is only right while the repository is private and only people you trust can push to it. A job runs without rights, without access to Docker and without the files of the machine, but it can reach the home network like any other program there.
