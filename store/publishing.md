# Publishing to the Chrome Web Store

Every release is sent to the
[Chrome Web Store](https://chromewebstore.google.com/detail/tab-audio-recorder/jplddchkckofkpkdkjfiofekhnekcokd)
by the `publish-store` job of the
[release workflow](../.github/workflows/release.yml). Nothing is done by hand:

1. semantic-release makes the release and packages
   `dist/tab-audio-recorder-store.zip`.
2. The job signs in to Google and runs
   [`scripts/publish-store.mjs`](../scripts/publish-store.mjs), which uploads
   the archive and submits it for review.
3. Google reviews it, usually within a few days, and publishes it once
   approved. Chrome then updates the extension for its users.

If a release arrives while the previous one is still waiting for its review,
the waiting one is cancelled and replaced: the store reviews one version at a
time, and the new one contains the old one.

Sources:
[Chrome Web Store API](https://developer.chrome.com/docs/webstore/using-api),
[service accounts](https://developer.chrome.com/docs/webstore/service-accounts),
[google-github-actions/auth](https://github.com/google-github-actions/auth),
[OpenID Connect in GitHub Actions](https://docs.github.com/en/actions/concepts/security/openid-connect).

## How the job signs in, without a password

No key, password or token of the store is saved in GitHub.

- A **service account** is a robot user of Google. It is the one allowed to
  publish the extension, in place of a personal Google account.
- When the job runs, GitHub hands it a signed pass that says "I am the
  `chrome-web-store` environment of this repository". The pass is valid for a
  few minutes.
- Google is told once, in the setup below, to trust that pass and nothing
  else. In exchange for it, Google gives the job a token of the service
  account, valid for ten minutes, with which the job talks to the store.

There is nothing to leak and nothing to renew. Google calls this
_Workload Identity Federation_.

## One-time setup

It needs the [gcloud](https://cloud.google.com/sdk/docs/install) and
[gh](https://cli.github.com/) commands. gcloud needs no installation in
[Cloud Shell](https://shell.cloud.google.com/).

### 1. Google Cloud

Create a project in the [Google Cloud console](https://console.cloud.google.com/projectcreate),
or pick an existing one. It costs nothing. Then:

```sh
PROJECT_ID="<your project id>"
REPO="youcefmegoura/chrome-extension-record-audio"
SERVICE_ACCOUNT="cws-publisher@${PROJECT_ID}.iam.gserviceaccount.com"

# The store API, and the API that hands out short-lived tokens.
gcloud services enable chromewebstore.googleapis.com iamcredentials.googleapis.com \
  --project "$PROJECT_ID"

# The robot user. It needs no role in the project.
gcloud iam service-accounts create cws-publisher \
  --project "$PROJECT_ID" \
  --display-name "Chrome Web Store publisher"

# Trust the passes of GitHub Actions, for this repository only.
gcloud iam workload-identity-pools create github \
  --project "$PROJECT_ID" --location global \
  --display-name "GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc github \
  --project "$PROJECT_ID" --location global \
  --workload-identity-pool github \
  --issuer-uri "https://token.actions.githubusercontent.com" \
  --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition "assertion.repository == '${REPO}'"

# Let the chrome-web-store environment, and nothing else, act as the robot.
POOL="$(gcloud iam workload-identity-pools describe github \
  --project "$PROJECT_ID" --location global --format 'value(name)')"
gcloud iam service-accounts add-iam-policy-binding "$SERVICE_ACCOUNT" \
  --project "$PROJECT_ID" \
  --role roles/iam.workloadIdentityUser \
  --member "principal://iam.googleapis.com/${POOL}/subject/repo:${REPO}:environment:chrome-web-store"
```

### 2. Chrome Web Store

In the [Developer Dashboard](https://chrome.google.com/webstore/devconsole),
open **Account** and add the address of the service account
(`cws-publisher@<your project id>.iam.gserviceaccount.com`). A publisher can
have one service account only.

Note your
[publisher id](https://developer.chrome.com/docs/webstore/using-api#obtain_your_publisher_id)
while you are there.

### 3. GitHub

Create the environment the job runs in, and give it three variables. None of
them is a secret.

```sh
gh api --method PUT "repos/${REPO}/environments/chrome-web-store"

gh variable set GCP_WORKLOAD_IDENTITY_PROVIDER --repo "$REPO" --env chrome-web-store \
  --body "$(gcloud iam workload-identity-pools providers describe github \
    --project "$PROJECT_ID" --location global --workload-identity-pool github \
    --format 'value(name)')"
gh variable set GCP_SERVICE_ACCOUNT --repo "$REPO" --env chrome-web-store \
  --body "$SERVICE_ACCOUNT"
gh variable set CWS_PUBLISHER_ID --repo "$REPO" --env chrome-web-store \
  --body "<your publisher id>"
```

In the settings of the repository, under **Environments > chrome-web-store**,
limit the deployment branches to `main`. Adding yourself as a required
reviewer there makes every store upload wait for your approval, if you want a
last look.

## When the job fails

The GitHub release is already made at that point. Fix the cause, then use
**Re-run failed jobs** on the workflow run: the archive is kept for seven days.

| Message | Cause |
| --- | --- |
| The sign-in step fails | A variable of the environment is missing or wrong, or the job did not run in the `chrome-web-store` environment. |
| `403` from the store | The service account is not added in the Developer Dashboard, or the publisher id is wrong. |
| The upload did not succeed | The store refused the package, for example a version that is not higher than the published one. The Developer Dashboard shows the reason. |

The visibility, the listing and the privacy answers are not changed by the
job; they stay as set in the dashboard (see [listing.md](listing.md)). After
changing the visibility there, publish once from the dashboard before the
next release.
