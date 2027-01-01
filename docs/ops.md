# 식단·재고·체중 관리 웹앱 — 운영 문서

버전: v0.2 (2026-11-06, 단계 1) / 근거: [`requirements-phase1.md`](requirements-phase1.md) NFR-04·05·06·07, [`decisions.md`](decisions.md) DEC-010·011·014·037·045·047~053

NFR-07이 요구하는 운영 문서(로컬 실행, 환경 변수, 배포, 백업·복원, 도메인 갱신, 장애 대응, 비용 확인)를 한곳에 둔다. 도메인·VM 은 2026-11-07 구매했다(§4 표, §9). 첫 배포·HTTPS·백업 복원 확인 결과는 수행한 뒤 §11 에 적는다.

## 1. 구성 요약

| 항목 | 값 |
| --- | --- |
| 리포지터리 | pnpm 모노레포. `apps/web`(Next.js 16), `apps/api`(NestJS 11), `packages/shared`(상수·순수 함수) |
| 런타임 | Node 22, pnpm 10.24 (`packageManager` 고정) |
| DB | PostgreSQL 18. 로컬은 embedded-postgres, 운영은 `postgres:18-alpine` 컨테이너 |
| ORM | Prisma 6. 스키마 `apps/api/prisma/schema.prisma`, 마이그레이션 `apps/api/prisma/migrations` |
| 인증 | 카카오 OAuth → HttpOnly·SameSite=Lax 쿠키의 HS256 JWT(7일). 서버 세션 저장소 없음 (D-07) |
| 오리진 | 웹·API 같은 오리진. `/api/*`만 API로 분기(운영 Caddy, 개발 Next rewrite) (D-14) |
| 이미지 | CI(GitHub Actions)가 `ghcr.io/<owner>/diet-api`, `diet-web`을 빌드·푸시. VM은 실행만 (DEC-011) |

## 2. 로컬 실행

```bash
pnpm install
pnpm --filter @diet/shared build          # 공유 패키지 (web·api가 dist를 참조)
pnpm --filter @diet/api prisma:generate

cp apps/api/.env.example apps/api/.env    # JWT_SECRET, KAKAO_* 채우기
cp apps/web/.env.example apps/web/.env

pnpm db:dev                                # 터미널 1: 로컬 PostgreSQL (127.0.0.1:54320, 데이터 .local/pgdata)
pnpm --filter @diet/api prisma:deploy      # 터미널 2: 마이그레이션 적용(db:dev·API dev 가 시작할 때도 자동 적용)
pnpm --filter @diet/api dev                # API :4000  (Swagger: http://localhost:4000/api/v1/docs)
pnpm --filter @diet/web dev                # 웹 :3000   (/api/* 는 :4000 으로 rewrite)
```

- 루트의 `pnpm dev`는 API·웹을 동시에 띄운다. Nest는 컴파일 때문에 웹보다 5~10초 늦게 뜨므로 그 사이 접속하면 "화면을 불러오지 못했습니다"(`app/error.tsx`)가 보인다. API 로그에 `Found 0 errors`가 찍힌 뒤 "다시 시도"를 누르면 된다.
- Prisma 스키마를 바꿀 때는 API dev 서버를 먼저 끈다. 실행 중인 API 프로세스가 쿼리 엔진 DLL을 잠가 `prisma generate`가 EPERM으로 실패한다(Windows).
- **개발·테스트용 계정**(DEC-067): `apps/api/.env` 에 `DEV_LOGIN_ENABLED=true` 가 있으면 로그인 화면에 '개발용 계정으로 들어가기' 버튼이 생기고 `GET /api/v1/auth/dev` 가 `dev:tester`(닉네임 '테스터') 계정으로 세션 쿠키를 발급한다. `/api/v1/auth/dev?as=second` 처럼 이름을 바꾸면 다른 계정이라 사용자 격리를 손으로 확인할 수 있다. 로컬 DB 에는 `dev:tester` 가 2026-11-08 에 만들어져 있다. production 에서 이 변수가 있으면 API 가 부팅을 거부하므로 운영에 샐 수 없다.
- **체험 계정**(DEC-113): `apps/api/.env` 에 `DEMO_ENABLED=true` 가 있으면 로그인 화면에 '로그인 없이 체험하기' 가 생기고 `/demo` 에서도 시작할 수 있다. 누를 때마다(살아 있는 체험 쿠키가 없으면) 예시 데이터가 든 계정이 하나 생기고 `DEMO_TTL_HOURS`(기본 24)시간 뒤 만료된다. 로컬 DB 에 쌓인 체험 계정은 매일 04:00 정리가 지우며, API 를 04:00 에 띄워 두지 않았다면 남아 있다(해가 없다. 지우려면 `.local/pgdata` 를 비우거나 그대로 둔다).
- 브라우저는 항상 `http://localhost:3000`으로 접근한다. 카카오 리다이렉트 URI도 `http://localhost:3000/api/v1/auth/kakao/callback`이어야 쿠키가 같은 오리진에 설정된다.
- 카카오 개발자 콘솔: 앱 생성 → 플랫폼 Web `http://localhost:3000` 등록 → 카카오 로그인 활성화 → Redirect URI 위 값 등록 → REST API 키를 `KAKAO_CLIENT_ID`, (보안 탭에서 켰다면) Client Secret을 `KAKAO_CLIENT_SECRET`에. 동의 항목은 닉네임만.
- Docker Desktop이 있으면 `deploy/docker-compose.yml`로 운영과 같은 구성을 로컬에서 띄울 수 있다(§4). 단계 0 개발 PC에는 Docker가 없어 embedded-postgres로 대체했다(DEC-050).
- **식사 사진 AI 추정**(단계 6, DEC-108·109): `apps/api/.env` 의 `ANTHROPIC_API_KEY` 가 비어 있으면 기능이 꺼진 채로 뜬다(`GET /ai/status` 가 `mealEstimate=false`). 키를 넣은 뒤 `pnpm --filter @diet/api ai:smoke` 로 연결을 확인한다(실제 호출 2번, 몇 센트). 나머지 값: `AI_MEAL_MODEL`(기본 `claude-opus-5-5`, 단가표 `src/domain/ai-cost.ts` 에 있는 것만 — 없는 모델이면 부팅 거부), `AI_MEAL_EFFORT`(`low`), `AI_MONTHLY_BUDGET_USD`(30), `AI_DAILY_LIMIT_PER_USER`(20), `AI_TIMEOUT_MS`(60000). `pnpm test` 는 가짜 추정기를 써서 키가 없어도 되고 크레딧을 쓰지 않는다. 평가는 `pnpm --filter @diet/api eval:meal`([`meal-photo-ai-plan.md`](meal-photo-ai-plan.md) §9).

## 3. 검증 명령

| 명령 | 내용 |
| --- | --- |
| `pnpm typecheck` | 세 패키지 `tsc --noEmit` (strict) |
| `pnpm test` | shared 단위 테스트, API 단위·e2e 테스트. e2e는 `DATABASE_URL`이 없으면 embedded-postgres를 임시로 띄운다(`apps/api/test/run-with-db.mjs`) |
| `pnpm --filter @diet/api test:e2e` | 인수 테스트: 단계 0(카카오 로그인 흐름, 격리, CSRF, 422, 로그아웃, 소프트 삭제) + 단계 1(시나리오 1·2·3·4·5·7, 외부 식사·추가 간식·D-03 보완·구매·목표·체중·오늘 화면, 동시 수정·멱등성 경쟁) |
| `pnpm --filter @diet/api openapi:export && pnpm --filter @diet/web api-types` | OpenAPI → `apps/web/src/lib/api-types.d.ts` 재생성. 둘 다 커밋하며 CI가 최신 여부를 검사한다 |
| `pnpm build` | shared → api(`nest build`) → web(`next build`, standalone) |
| `pnpm format:check` | Prettier |

CI(`.github/workflows/ci.yml`)는 push·PR마다 위를 모두 돌리고, `main` push면 두 이미지를 GHCR에 올린다(태그 `latest`, `<sha>`).

## 4. 배포 (VM)

실제 값(2026-11-07 구매, DEC-062):

| 항목 | 값 |
| --- | --- |
| VM | AWS Lightsail, 월 12달러 플랜(RAM 2GB·SSD 60GB), 고정 IP `16.179.16.224`, 방화벽 22/80/443 |
| 도메인 | `kkinilog.com`, Cloudflare Registrar(연 11.17달러, 자동 갱신·Transfer lock·WHOIS 비공개) |
| DNS | Cloudflare. `A @ → 16.179.16.224`, `CNAME www → kkinilog.com`, 둘 다 **DNS only**(프록시 끔). Caddy 가 Let's Encrypt 를 직접 받으므로 프록시를 켜면 발급이 실패한다 |
| 이미지 | GHCR 공개 패키지 `ghcr.io/chaeseungyun/diet-api`, `diet-web`. 익명 pull 가능, `docker login` 불필요 |
| 배포 | `main` push → CI `verify` → `images` → `deploy`(SSH 로 VM 에서 pull·up, 아래 4-2) |

### 4-1. VM 1회 준비

```bash
# (로컬) Lightsail 키로 접속. 기본 사용자는 Ubuntu 이미지 기준 ubuntu
ssh -i <키>.pem ubuntu@16.179.16.224

# 패키지·스왑(2GB RAM 이라 이미지 pull·마이그레이션 때 여유용)
sudo apt update && sudo apt install -y docker.io docker-compose-v2 age rclone git
sudo usermod -aG docker $USER && newgrp docker
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

# 저장소·환경 변수 (deploy/.env 는 커밋하지 않는다)
git clone https://github.com/chaeseungyun/diet_management.git ~/diet && cd ~/diet
cp deploy/.env.example deploy/.env && nano deploy/.env
#   DOMAIN=kkinilog.com, POSTGRES_PASSWORD=<openssl rand -hex 24 출력>, JWT_SECRET=<openssl rand -hex 48 출력>(hex: 접속 URL 에 안전),
#   KAKAO_CLIENT_ID / KAKAO_CLIENT_SECRET, BACKUP_RECIPIENT(age 공개 키, §5), BACKUP_REMOTE(rclone 원격, 없으면 비움)
chmod 600 deploy/.env

# 첫 기동(이후는 CD 가 한다)
docker compose -f deploy/docker-compose.yml --env-file deploy/.env pull
docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d
docker compose -f deploy/docker-compose.yml --env-file deploy/.env ps
docker compose -f deploy/docker-compose.yml --env-file deploy/.env logs caddy | tail -20   # certificate obtained 확인
curl -fsS https://kkinilog.com/api/v1/health

# 배포 전용 SSH 키(Lightsail .pem 은 GitHub 에 올리지 않는다)
ssh-keygen -t ed25519 -N '' -C deploy@github -f ~/.ssh/deploy_key
cat ~/.ssh/deploy_key.pub >> ~/.ssh/authorized_keys
cat ~/.ssh/deploy_key          # → GitHub secret DEPLOY_SSH_KEY (전체, BEGIN~END)
ssh-keyscan -t ed25519 16.179.16.224 2>/dev/null   # → DEPLOY_HOST_KEY (한 줄)
rm ~/.ssh/deploy_key           # 개인키는 GitHub 에만 둔다
```

### 4-2. 자동 배포(CD)

- GitHub → Settings → Secrets and variables → Actions 에 `DEPLOY_HOST`(`16.179.16.224`), `DEPLOY_USER`(`ubuntu`), `DEPLOY_SSH_KEY`, `DEPLOY_HOST_KEY` 를 넣는다.
- `main` 에 push 하면 `verify` 통과 → 두 이미지를 `latest`·`<sha>` 로 GHCR 에 올림 → `deploy` job 이 VM 에서 `git pull --ff-only` 뒤 `<sha>` 태그로 `pull`·`up -d` 하고 `/api/v1/health` 를 확인한다. 동시 배포는 `deploy-production` 그룹으로 직렬화한다.
- VM 의 `~/diet` 는 `main` 을 추적하고 로컬 수정이 없어야 한다(`deploy/.env` 는 untracked 라 괜찮다). compose 변경은 이 `git pull` 과 `up -d` 로 반영된다. **Caddyfile 변경은 파일만 바뀌고 Caddy 는 옛 설정으로 계속 돈다**(`up -d` 는 연결된 파일 내용이 바뀐 것만으로 컨테이너를 다시 만들지 않는다). 배포 뒤 VM 에서 검사하고 다시 띄운다: `docker run --rm -e DOMAIN=kkinilog.com -v ~/diet/deploy/Caddyfile:/etc/caddy/Caddyfile:ro caddy:2-alpine caddy validate --config /etc/caddy/Caddyfile` 가 `Valid configuration` 을 내면 `docker compose -f deploy/docker-compose.yml --env-file deploy/.env restart caddy`(몇 초 끊긴다). `caddy reload` 가 아니라 `restart` 인 이유: `git pull` 이 파일을 새로 만들어 바꾸므로 돌고 있는 컨테이너는 옛 파일을 계속 보고 있다.
- 수동 배포가 필요하면 4-1 의 "첫 기동" 명령을 그대로 친다(`latest` = 마지막 성공 push).

- API 컨테이너는 기동 시 `prisma migrate deploy`를 실행한다. **DB 변경이 이전 앱 버전과 호환되는지**(컬럼 삭제·NOT NULL 추가 등) 배포 전에 확인한다(NFR-05).
- 롤백: Actions 에서 이전에 성공한 run 의 `deploy` job 을 Re-run 하거나, VM 에서 `API_IMAGE=…:<이전 sha> WEB_IMAGE=…:<이전 sha>` 를 앞에 붙여 `up -d`. 마이그레이션은 되돌리지 않으므로 호환성 확인이 롤백의 전제다.
- 카카오 콘솔에 운영 Redirect URI `https://kkinilog.com/api/v1/auth/kakao/callback` 과 플랫폼 Web 사이트 도메인 `https://kkinilog.com` 을 추가한다. 출시 대상 계정 정책은 미정(DEC-038).
- 단계 0 완료 조건의 배포·HTTPS·백업 복원 확인은 첫 배포 때 수행하고 결과를 §11 에 적는다.

### 4-3. 웹 푸시(VAPID) 켜기 (단계 2, DEC-072·074·075)

키가 없어도 API 는 푸시가 꺼진 채로 정상 기동한다. 그래서 순서는 코드 배포 → 키 설정 → 웹 S-71 에서 구독이다.

1. 키 만들기(한 번만). VAPID 는 "이 푸시는 우리 서버가 보냈다" 를 증명하는 키 쌍이라 한 번 만들어 계속 쓴다. PC 에서 `npx web-push@3.6.7 generate-vapid-keys`, 또는 VM 에서 `docker run --rm node:22-alpine npx -y web-push@3.6.7 generate-vapid-keys`.
2. VM 의 `deploy/.env` 에 넣는다: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT=mailto:<연락받을 주소>`(푸시 서비스가 문제 시 연락하는 곳), `NOTIFICATIONS_ENABLED=true`. 셋 중 하나만 있거나 형식이 틀리면 API 가 부팅을 거부한다(잘못된 키로 조용히 실패하지 않게).
   - **GitHub 시크릿에는 넣지 않는다.** 시크릿은 배포용 SSH 정보(`DEPLOY_*`)만 두고, 앱 환경 변수는 VM 의 `deploy/.env` 에만 있다(Compose 가 `--env-file` 로 읽는다). 로컬 `apps/api/.env` 에는 따로 만든 로컬 전용 키를 쓴다 — 로컬 키가 새도 운영 사용자에게 알림을 보낼 수 없고, 로컬 API 를 실수로 운영 DB 에 붙여도 서명이 맞지 않아 발송되지 않는다.
3. `docker compose up -d api` — 환경 변수는 컨테이너를 다시 만들어야 반영된다(`restart` 로는 안 바뀜).
4. 확인: `curl -s https://<도메인>/api/v1/push/public-key` 는 로그인 쿠키가 필요하므로 웹 S-71 의 '테스트 발송' 으로 본다. 로그에는 알림이 나갈 때 `tick claimed=… sent=…` 가 남는다.
5. **개인키 보관**: `VAPID_PRIVATE_KEY` 는 백업 비밀 키(§5)처럼 VM 밖(비밀번호 관리자)에도 둔다. 잃거나 바꾸면 모든 기기 구독이 무효가 되어 사용자가 알림을 다시 켜야 한다.
6. 발송만 멈추기: `NOTIFICATIONS_ENABLED=false` 후 3번. 구독·설정은 그대로 남는다.

### 4-4. 체험 계정 켜기 (DEC-113)

코드가 배포돼도 `DEMO_ENABLED` 가 비어 있으면 꺼진 채다(버튼 없음, `POST /auth/demo` 404).

1. VM 의 `deploy/.env` 에 `DEMO_ENABLED=true` 를 넣는다. 필요하면 `DEMO_TTL_HOURS`(1~168, 기본 24)·`DEMO_MAX_ACTIVE`(동시에 살아 있는 체험 계정 수, 기본 100)도.
2. `docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d api`(환경 변수는 컨테이너를 다시 만들어야 반영된다).
3. 확인: `curl -s https://<도메인>/api/v1/auth/demo` 가 `{"enabled":true,"ttlHours":24}`. 브라우저에서 `https://<도메인>/demo` → '체험 시작하기' → 오늘 화면 맨 위에 체험 계정 띠가 보이는지.
4. 로그: 만들 때 `demo started active=<살아 있는 수> days=14 ms=<걸린 시간>`, 매일 정리 줄 끝의 `guests=<지운 수>`. 넘쳐서 거절하면 `demo start refused: rate`·`demo start refused: full active=<수>`, 만들다 실패하면 `demo seed failed`(그 계정은 바로 지운다). IP 는 로그에 남기지 않는다.
5. 끄기: `DEMO_ENABLED` 를 비우고 2번. 이미 만들어진 체험 계정은 만료까지 쓸 수 있고 정리 작업이 지운다.
6. 지금 살아 있는 체험 계정 수: `SELECT count(*) FROM users WHERE guest_expires_at > now();`. 실제 사용자 수를 셀 때는 `WHERE guest_expires_at IS NULL` 을 붙인다.
7. 만료를 기다리지 않고 모두 지우려면 `UPDATE users SET guest_expires_at = now() WHERE guest_expires_at IS NOT NULL;` 뒤 다음 04:00 정리를 기다린다(행을 직접 `DELETE` 하면 FK 때문에 실패한다).

## 5. 백업·복원 (DEC-014: 매일 1회, 7일 보관, RPO/RTO 24h)

```bash
# 키 쌍 만들기(한 번만, DEC-085). 공개 키는 암호화, 비밀 키는 복원에만 쓴다.
age-keygen -o ~/diet-backup-key.txt        # "Public key: age1…" 이 출력된다
#   1) 출력된 age1… 을 deploy/.env 의 BACKUP_RECIPIENT 에 넣는다
#   2) 파일 안의 AGE-SECRET-KEY-1… 한 줄을 비밀번호 관리자에 보관한다
#   3) 복원 시험이 끝나면 서버의 ~/diet-backup-key.txt 를 지운다

# 백업: pg_dump → gzip → age 암호화 → backups/ + rclone 원격(BACKUP_REMOTE)
./scripts/backup.sh
# cron (매일 03:10 KST = 18:10 UTC). 로그는 홈에 둔다(/var/log 는 ubuntu 가 쓸 수 없다)
10 18 * * * cd /home/<user>/diet && ./scripts/backup.sh >> /home/<user>/diet-backup.log 2>&1

# 복원 시험(별도 DB): 출시 전 1회 필수. 비밀 키 파일은 ~/diet-backup-key.txt (다른 곳이면 BACKUP_KEY_FILE=<경로>)
TARGET_DB=diet_restore_test ./scripts/restore.sh backups/diet-<stamp>.sql.gz.age
# 운영 복원(확인 질문 있음, API 정지 후 복원)
./scripts/restore.sh backups/diet-<stamp>.sql.gz.age
```

- 서버에는 **공개 키(`BACKUP_RECIPIENT`)만** 둔다. 공개 키로는 암호화만 되므로 서버가 털려도 백업 파일을 풀 수 없다. **비밀 키(`AGE-SECRET-KEY-1…`)는 VM 밖(비밀번호 관리자)에 보관**하고, 복원할 때만 `~/diet-backup-key.txt`(권한 600)로 올렸다가 지운다. 비밀 키를 잃으면 백업은 복원할 수 없다.
- `restore.sh` 는 DB 를 지우기 전에 파일이 그 키로 풀리는지 먼저 확인한다. 풀리지 않으면 아무것도 바꾸지 않고 끝난다.
- 외부 저장소(`BACKUP_REMOTE`)가 없는 동안에는 백업이 VM 디스크에만 있다. 가끔 PC 로 내려받아 둔다: `scp -i <키>.pem "ubuntu@<IP>:~/diet/backups/diet-*.sql.gz.age" ./`
- 백업에는 사진 등 파일이 없다(DEC-014·DEC-069). 식사 사진은 EXT-02 부터 VM 볼륨 `data/photos/` 에 리사이즈본만 7~30일 보관되고 백업 밖이다. 디스크를 잃으면 사진은 복구되지 않는다(사용자 안내 문구에 포함). 프로필 사진(DEC-104, `data/photos/<user_id>/avatar/`)은 만료 없이 보관하지만 역시 백업 밖이다: 디스크를 잃고 DB 만 복원하면 `users.avatar_id` 는 남고 파일이 없어 화면이 닉네임 첫 글자로 떨어진다. 복원 뒤 `UPDATE users SET avatar_id = NULL WHERE avatar_id IS NOT NULL;` 로 정리한다(사용자는 다시 올리면 된다). 개인 식사 내용은 DB에 있으므로 백업 파일 자체를 공개 저장소에 두지 않는다.
- 백업 만료: 7일 후 로컬·원격 모두 삭제. 계정 삭제 요청 시 "최대 7일 안에 백업에서도 사라진다"로 안내한다(NFR-04).

## 6. 계정·개인 데이터 삭제 절차 (NFR-04)

1. 사용자가 S-73에서 삭제 요청 → `DELETE /api/v1/me` → `users.deleted_at` 설정, 쿠키 삭제. 이후 같은 카카오 계정의 로그인·모든 요청은 거부된다.
2. 운영자는 7일 안에 하드 삭제를 수행한다(단계 1에서 사용자 소유 테이블이 늘어나면 FK cascade 스크립트로 확장):
   ```bash
   docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec -T db \
     psql -U diet -d diet -c "DELETE FROM users WHERE deleted_at IS NOT NULL AND deleted_at < now() - interval '7 days';"
   ```
3. 백업은 7일 보관이므로 그 뒤에는 어디에도 남지 않는다.
4. 식사 사진(DEC-086)은 DB 밖 파일이다. 하드 삭제 전에 그 사용자의 폴더를 지운다: `rm -rf ~/diet/data/photos/<user_id>`(프로필 사진 `avatar/` 도 이 폴더 안이라 함께 지워진다, DEC-104). `meal_photos` 행은 `users` 를 참조하므로 2번의 삭제보다 먼저 지워야 한다(다른 사용자 소유 테이블과 같다).
5. AI 사용량(`ai_usages`, DEC-109)도 `users` 를 참조한다. 2번의 삭제보다 먼저 그 사용자의 행을 지운다(금액 합계가 필요하면 지우기 전에 `SELECT sum(cost_usd)` 를 적어 둔다 — 지우면 이번 달 예산 계산에서도 빠진다).
6. 체험 계정(DEC-113)은 이 절차와 무관하게 만료 뒤 매일 정리 작업이 행과 사진 폴더를 자동으로 지운다(`GuestPurgeService`). 실제 사용자의 하드 삭제는 여전히 위 수동 절차다.

## 7. 로그·관찰 (NFR-05)

- 컨테이너 로그는 json-file 드라이버, 파일당 10MB·5개로 순환. `docker compose logs -f api`.
- API 로그에 개인 식사 내용·토큰·비밀을 남기지 않는다. 로그인 실패는 사유 코드만(`kakao login failed: state_mismatch`).
- 스케줄러 로그: 알림을 보낸 실행만 `tick claimed=… sent=… retried=… expired=…` 한 줄, 매일 04:00 `daily cleanup idempotencyKeys=… deliveries=… alertResets=… photos={…}`(사진: `drafts` 임시 사진, `retentionDays` 보관 일수, `purged` 만료 파일, `swept` 삭제분, `orphanFiles` 행 없는 파일) 와 `avatars=N`(어느 사용자도 가리키지 않는 프로필 사진 파일 수, DEC-104). 사용자 식사 내용·endpoint·키는 남기지 않는다.
- AI 추정 로그(DEC-109): 호출마다 `meal estimate status=ok|<사유> model=… photos=N hint=0|1 retry=0|1 in=… out=… usd=… reserved=… ms=…`. 사용자·사진·설명·결과 내용과 키는 남기지 않는다. 공급자 실패는 `meal estimate failed reason=… status=… request=…`(`auth`·`billing`·`bad_request` 는 error). 매일 04:00 정리 로그의 `ai={"abandoned":N,"deleted":N,"monthUsd":X}` 에서 이번 달 지출을 본다(서버 계산값. 실제 청구는 Console 의 Usage). 예산을 넘겨 거부하면 `ai budget exceeded spent=… reserve=… budget=…`(error).
- AI 추정 지표(DEC-111)는 로그가 아니라 DB 에서 본다 → §7-1.
- 사진 저장 공간 경고(DEC-087, 운영자 알림은 로그뿐이다): `docker compose logs api | grep -i photo` 로 본다. `photo retention below 30 days`(warn) 는 유입이 늘어 보관 일수가 줄었다는 뜻이고, `photo storage full, uploads are refused`·`photo upload refused`(error) 는 보관량이 20 GB 이상이거나 디스크가 80 % 를 넘어 업로드를 막고 있다는 뜻이다. 뒤쪽이면 `df -h`·`du -sh ~/diet/data/photos`·`docker system df` 로 무엇이 찼는지 먼저 본다. 사진 파일을 손으로 지우지 않는다(DB 행과 어긋난다. 행 없는 파일은 정리 작업이 지운다).
- 확인 항목(주 1회): `df -h`(디스크, 80 % 초과면 정리), `docker stats --no-stream`(메모리, 2GB 기준), `docker compose ps`(재시작 횟수), `/api/v1/health`, 백업 로그, 월 예상 비용(공급자 콘솔). EXT-02 뒤에는 `du -sh data/photos`(사진 예산 20 GB, DEC-069)와 사진 정리 작업 로그(계산된 보관 일수가 30 미만이면 알림)를 추가한다.
- 메모리 실측(단계 0 완료 조건, 요구사항 §7-5). 2026-11-07 첫 배포 직후, 사용자 0명 유휴 상태의 `docker stats --no-stream`:

  | 컨테이너 | 메모리 | 비고 |
  | --- | --- | --- |
  | `diet-api-1` | 67 MiB | NestJS + Prisma |
  | `diet-caddy-1` | 56 MiB | 인증서 발급 직후 |
  | `diet-web-1` | 50 MiB | Next standalone |
  | `diet-db-1` | 46 MiB | PostgreSQL 18, 기본 설정 |
  | 합계 | 약 219 MiB / 1.86 GiB (12%) | CPU 0%. 스왑 2GB 별도 |

  유휴 기준이라 실사용·마이그레이션·백업 시점에 다시 재서 비교한다. 2GB 플랜은 여유가 충분하고 Next 정적 내보내기 대안(DEC-010)은 필요 없다.

## 7-1. AI 추정 지표 조회 (DEC-111)

VM 에서 `docker compose -f deploy/docker-compose.yml --env-file deploy/.env exec -T db psql -U diet -d diet` 로 들어가 실행한다(로컬은 `DATABASE_URL` 의 DB). 모두 합계·비율만 내는 조회다. **남의 메뉴 이름·값을 줄 단위로 들여다보는 조회는 그 사용자의 동의 없이 하지 않는다**(안내 문구는 Anthropic 전송까지만 알린다).

- 날짜별 호출 수·성공·다시 추정·설명 붙인 호출·평균 사진 장수·비용·지연(최근 30일). 사진 없이 메뉴 이름만 보낸 호출(DEC-114)은 `photo_count = 0` 이다:

  ```sql
  SELECT (created_at AT TIME ZONE 'Asia/Seoul')::date AS day,
         count(*) AS calls,
         count(*) FILTER (WHERE status = 'succeeded') AS ok,
         count(*) FILTER (WHERE is_retry) AS retries,
         count(*) FILTER (WHERE has_hint) AS with_hint,
         round(avg(photo_count), 1) AS photos_avg,
         round(sum(cost_usd), 3) AS usd,
         round(percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)) AS p50_ms,
         round(percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)) AS p95_ms
  FROM ai_usages
  WHERE created_at > now() - interval '30 days'
  GROUP BY 1 ORDER BY 1 DESC;
  ```

- 결과별 호출 수와 비용(실패 사유는 `error_code`):

  ```sql
  SELECT coalesce(error_code, '(성공)') AS result, count(*) AS calls, round(sum(cost_usd), 3) AS usd
  FROM ai_usages
  WHERE created_at > now() - interval '30 days'
  GROUP BY 1 ORDER BY 2 DESC;
  ```

- 수정률과 고친 크기. `edited_pct` 는 AI 줄 중 고쳐 저장한 비율, `kcal_shift_avg`·`kcal_shift_pct` 는 열량을 고친 줄에서 "저장한 값 − AI 값"의 평균이다(음수면 AI 가 높게 잡는다는 뜻). 원래 값을 남기기 시작한 뒤(DEC-111)의 줄만 센다:

  ```sql
  SELECT count(*) AS ai_lines,
         count(*) FILTER (WHERE ai_edited) AS edited,
         round(100.0 * count(*) FILTER (WHERE ai_edited) / nullif(count(*), 0), 1) AS edited_pct,
         count(*) FILTER (WHERE ai_edited AND name <> ai_name) AS renamed,
         round(avg(kcal - ai_kcal) FILTER (WHERE kcal <> ai_kcal), 0) AS kcal_shift_avg,
         round(100.0 * avg((kcal - ai_kcal) / nullif(ai_kcal, 0)) FILTER (WHERE kcal <> ai_kcal), 1) AS kcal_shift_pct
  FROM meal_outside_items
  WHERE source = 'ai_estimate' AND ai_name IS NOT NULL;
  ```

- 하루 상한(20회)에 닿은 사용자 수:

  ```sql
  SELECT (created_at AT TIME ZONE 'Asia/Seoul')::date AS day, count(DISTINCT user_id) AS users_at_limit
  FROM (
    SELECT user_id, created_at, count(*) OVER (PARTITION BY user_id, (created_at AT TIME ZONE 'Asia/Seoul')::date) AS n
    FROM ai_usages
    WHERE status = 'reserved' OR cost_usd > 0
  ) t
  WHERE n >= 20
  GROUP BY 1 ORDER BY 1 DESC;
  ```

- 사진을 올린 식단 외 식사 중 AI 로 채운 비율(최근 30일, 추가 간식 포함). `ai_pct_of_photo` 가 높으면 "사진을 올리면 바로 분석"을 기본값으로 삼을 근거가 되고, 낮으면 사진을 다른 이유(친구에게 보이기, 직접 입력)로 올리는 사람이 많다는 뜻이다. 보관 기간이 지난 사진도 행은 남아 있어 계속 세지만, 사용자가 지운 사진은 빠진다:

  ```sql
  SELECT count(*) AS outside_meals,
         count(*) FILTER (WHERE has_photo) AS with_photo,
         count(*) FILTER (WHERE has_photo AND used_ai) AS with_photo_ai,
         round(100.0 * count(*) FILTER (WHERE has_photo AND used_ai)
               / nullif(count(*) FILTER (WHERE has_photo), 0), 1) AS ai_pct_of_photo,
         count(*) FILTER (WHERE NOT has_photo) AS typed_only
  FROM (
    SELECT r.id,
           EXISTS (SELECT 1 FROM meal_photos p
                   WHERE p.meal_record_id = r.id AND p.deleted_at IS NULL) AS has_photo,
           EXISTS (SELECT 1 FROM meal_outside_items i
                   WHERE i.meal_record_id = r.id AND i.source = 'ai_estimate') AS used_ai
    FROM meal_records r
    WHERE r.kind = 'outside' AND r.status = 'eaten'
      AND r.created_at > now() - interval '30 days'
  ) t;
  ```

읽는 법: 수정률이 높고 한쪽으로 치우치면 지시문을 고칠 근거다(고치면 `eval:meal` 을 다시 돌린다). 고치지 않은 줄이 정확하다는 뜻은 아니다 — 눈에 띄게 틀릴 때만 고치기 때문이다. 정확도는 계량 표본 평가로만 잰다. `retries` 가 많으면 첫 결과가 자주 마음에 들지 않는다는 뜻이고, `p95_ms` 가 10초를 넘기 시작하면 진행 문구·작업 큐(DEC-107)를 다시 본다.

## 8. 장애 대응

| 증상 | 확인 | 조치 |
| --- | --- | --- |
| 사이트 전체 불통 | `docker compose ps`, Caddy 로그 | `up -d`로 재기동. 인증서 발급 실패면 DNS·80/443 개방 확인 |
| `/health` 503 | DB 컨테이너 상태, 디스크 | DB 재기동. 디스크 가득이면 로그·백업 정리 |
| 로그인 실패(`/login?error=1`) | API 로그의 사유 코드 | `state_mismatch`: 쿠키 차단·오리진 불일치. `kakao_token_exchange_failed`: 카카오 콘솔의 Redirect URI·키 확인 |
| 배포 후 오류 | 이미지 태그, 마이그레이션 로그 | 이전 태그로 롤백(§4). 마이그레이션 실패면 복원 시험 DB에서 재현 |
| 서버 재시작 후 알림 폭주(단계 2) | `notification_deliveries` 의 `status`·`failure_reason` | 설계상 예약 15분이 지난 알림은 보내지 않고 선점된 pending 은 `expired` 로 바뀐다(DEC-074·075). 발생하면 버그로 기록 |
| 알림이 안 옴 | S-71 테스트 발송 결과, `notification_deliveries.failure_reason`, API 로그 | `gone 410`: 구독 만료 → 기기에서 알림 다시 켜기. `permanent 403`: VAPID 키 불일치(키를 바꿨는지 확인). `no_subscription`: 활성 구독 없음. 기록 자체가 없으면 설정(시각·쓰는 끼니·식단 끼니 여부)과 `NOTIFICATIONS_ENABLED` 확인 |
| 'AI로 메뉴 채우기'(AI 추정) 가 실패함(`502 AI_UPSTREAM`) | `docker compose logs api \| grep "meal estimate"` 의 `reason` | `auth`: 키 만료·폐기 → Console 에서 새 키를 발급해 `deploy/.env` 의 `ANTHROPIC_API_KEY` 를 바꾸고 `up -d`. `billing`: 플랜 크레딧 소진 → 다음 달 갱신까지 기능이 멈춘다(자동 충전은 켜지 않는다, DEC-108). `timeout`·`upstream`·`rate_limit`: 공급자 쪽 문제, 잠시 뒤 다시. `bad_request`: 요청 형식 문제 → 버그로 기록. 어느 경우든 직접 입력은 그대로 된다 |
| 'AI로 메뉴 채우기'(AI 추정) 가 한도로 막힘(`422 AI_BUDGET_EXCEEDED`) | 정리 로그의 `ai=…monthUsd`, `SELECT status, error_code, count(*), sum(cost_usd) FROM ai_usages WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Seoul') AT TIME ZONE 'Asia/Seoul' GROUP BY 1, 2` | 실제 사용이 많은 것이면 `AI_MONTHLY_BUDGET_USD` 를 올릴지 판단(크레딧 $100 안에서). `timeout`·`abandoned` 가 많으면 실제보다 크게 잡힌 것이다(응답을 받지 못한 호출은 예약액 전부를 비용으로 본다) → 원인을 먼저 본다 |

## 9. 비용·도메인 (NFR-06)

- 월 환산 20,000원 상한. 확인 주기: 매월 1일 공급자 청구서 + 도메인 갱신일(연 1회) 캘린더 등록.
- 실제 금액(2026-11-07): Lightsail 월 12달러 + 도메인 연 11.17달러(월 환산 약 0.93달러) = 월 약 12.93달러. 환율 1,400원이면 약 18,100원으로 상한 안이지만 여유가 2천원 안쪽이라 환율·스냅샷·전송량 초과를 매월 확인한다(DEC-012). 도메인 선결제는 11월 한 달에 몰린다.
- 도메인 갱신: 자동 갱신 켜기, 만료 30일 전 알림. 등록기관 계정 2단계 인증.
- AI 추정 비용(DEC-108): Claude Max 플랜의 월 $100 API 크레딧으로 내며 현금 지출이 아니라 위 상한에 넣지 않는다. Console 에 구매 크레딧·자동 충전을 두지 않는다(소진되면 요청이 멈출 뿐 청구되지 않는다). 서버 쪽 상한은 월 $30·사용자당 하루 20회. **구독을 끝내면** 싼 모델로 내리거나(`AI_MEAL_MODEL=claude-haiku-5-5`) 키를 비워 기능을 끈다.
- API 키(`ANTHROPIC_API_KEY`): 로컬용·운영용을 따로 발급한다. 만료일을 정해 발급했다면 여기에 적는다 — 로컬: (미기록) / 운영: 발급해 VM `deploy/.env` 에 넣음(2026-12-22 사용자 확인, 만료일 미기록). 만료 2주 전에 새 키를 발급해 바꾸고 옛 키는 Console 에서 폐기한다. 키가 새면 Console 에서 바로 폐기한다.

## 10. 단계 1 상태 (2026-11-06)

- 완료: API §2·§3·§4·§6·§7·§8(완료 제외)·§9 전부, 마이그레이션 `phase1_core`, 단위 테스트 22건·e2e 27건 통과, 웹 화면 S-03·S-10~S-13·S-20~S-24·S-30~S-35·S-50·S-51·S-70, `next build`·SSR 스모크(모든 화면 200, 404·비로그인 307) 확인.
- 단계 2 로 넘긴 것: 하루 완료 API·S-14, 재고 현황·원장 화면·예측·보정(S-40~S-42), `POST /plans/overrides/batch/preview`, 통계·알림·PWA, 통계 탭, 알림 설정·계정 삭제 화면.
- 사용자 확인 필요: 실제 브라우저에서 각 화면의 조작(먹었음 1탭, 품목 수정, 영양 보완 다이얼로그, 받았음 처리, 캘린더 예외) — SSR 렌더만 자동 확인했고 클라이언트 조작은 e2e 범위 밖이다.

## 10-1. 단계 2 상태 (2026-11-08)

- 착수 전 질문 2개 닫힘(D-21 음수 재고, D-22 알림 한 체계).
- 완료: 하루 완료 API `GET/PUT/DELETE /days/{date}/completion` + `GET /days/{date}` 의 `completionCheck`(DEC-065), e2e 5건(`test/completion.e2e-spec.ts`). 웹 S-10 ⑧·S-14(`components/day/day-complete.tsx`), `next build` 통과. 브라우저에서의 다이얼로그 조작(아니오 → 안 먹음 저장, 완료 해제)은 사용자 확인 필요. e2e 파일은 한 DB 를 공유하므로 `jest.config.ts` 의 `maxWorkers: 1` 로 직렬 실행한다.
- 완료: 통계 `GET /stats/summary`·`/stats/daily`(DEC-068), 단위 5건·e2e 5건(`test/stats.e2e-spec.ts`). 웹 S-60(`/stats`)·하단 '통계' 탭, `next build` 통과. 로컬 `dev:tester` 계정에 2주치 예시 기록을 넣어 계산값을 손으로 센 값과 대조했고, 모든 기간 변형이 200 으로 렌더됨을 확인했다. Chrome 확장 미연결로 실제 브라우저 화면(차트 겹침·모바일 폭)은 사용자 확인 필요.
- 로컬 `dev:tester` 는 가입일을 14일 전으로 바꾸고 식품 3개·식단 2개·식단표·목표·기록을 넣은 상태다(통계 확인용). 깨끗한 계정이 필요하면 `/api/v1/auth/dev?as=<새 이름>` 으로 새로 만든다.
- 완료: PWA-1(DEC-073) — `app/manifest.ts`, 아이콘(`public/icons/`, 다시 만들 때 `pnpm --filter @diet/web icons`), 푸시 전용 서비스 워커 `public/sw.js`(fetch 캐시 없음, `Cache-Control: no-cache`), iOS 메타·safe area, S-72 `/settings/install`, 오늘 화면 설치 배너. 운영 빌드에서 매니페스트·아이콘·`sw.js` 헤더, PC 크롬에서 워커 활성화·설치 버튼 확인. 갤럭시 크롬 실기기 확인 완료(삼성 인터넷 '앱스' 설치는 Play 프로텍트 차단 → 크롬 권장 안내로 대응). 남은 실기기 확인: 아이폰에서 홈 화면 추가 → 앱에서 카카오 로그인 → 로그인 유지 여부를 먼저 본다(`screens.md` §9-11).
- 진행: 알림 1/3(DEC-074) — 스키마(`notification_settings`·`push_subscriptions`·`notification_deliveries`), 환경 변수 `VAPID_PUBLIC_KEY`·`VAPID_PRIVATE_KEY`·`VAPID_SUBJECT`·`NOTIFICATIONS_ENABLED`(비우면 푸시 꺼진 채로 부팅, 스케줄러를 켜려면 3개 필요), API `GET/PUT /notification-settings`·`GET /push/public-key`·`POST /push/subscriptions`(알려진 푸시 서비스 호스트만, SSRF 방지)·`POST /push/subscriptions/unsubscribe`. 단위 45건·e2e 50건 통과. 운영 `deploy/.env` 에 VAPID 4줄을 추가할 것(비워 둬도 부팅됨).
- 진행: 알림 2/3(DEC-075) — 판정 함수 `src/domain/notifications.ts`, `NotificationScheduler`(`@nestjs/schedule@6.1.3` 매분), `WebPushSender`(`web-push@3.6.7`), `POST /push/test`, `GET /notifications`, 매일 04:00 정리 작업(`src/maintenance/`). 단위 67건·e2e 62건(발송 12 추가: 같은 시각 두 실행 → 1건, 재시도 임대, 410 해제, 만료, 정리). 실제 푸시 서비스로의 발송은 S-71 뒤 실기기에서 확인한다. e2e 가 "pre-existing shared memory block is still in use" 로 실패하면 이전 실행의 테스트 Postgres 작업자 프로세스가 남은 것이므로 부모 없는 `postgres.exe --forkchild` 를 종료한다(개발 DB `-p 54320` 은 건드리지 않음).
- 진행: 알림 3/3(DEC-076) — 웹 S-71 `/settings/notifications`(이 기기 권한·구독 상태, 알림 켜기·끄기·테스트 발송, 끼니별 시각, 재알림, 소진 알림 비활성, 최근 7일 기록), `src/lib/push.ts`, 로그인 영역의 `PushSync`(앱 열 때 재등록), 로그아웃 시 서버 구독 해제, S-70·사이드바 '알림' 링크. `next build` 통과, 로컬 서버 렌더 200 확인. 권한 대화상자·실제 수신은 브라우저·실기기에서 사용자 확인 필요.
- 확인(2026-11-11): 운영 VAPID 키 설정, 갤럭시 크롬·아이폰 홈 화면 앱에서 테스트 알림 수신.
- 진행: 알림 접근성(DEC-077) — `POST /notification-settings/enable-meals`, '알림 켜기' 시 쓰는 끼니 일괄 켜기, 오늘 화면 알림 배너, S-72 알림 링크, 서비스 워커 `renotify`(재알림이 소리 없이 교체되던 버그). e2e 63건 통과.
- 다음(나중): 매분 판정의 소요 시간 로그·대상 사용자 SQL 필터(사용자 수가 늘 때), S-71 팝업 설정 안내.
- 완료(2026-11-12, DEC-080): 소진 예측 `src/domain/forecast.ts`, `GET /stock`·`/stock/{id}`·`/stock/{id}/movements`, 버린 양(`wasteQuantity`), 오늘 화면 `depleting`, 날짜 예외 저장 응답의 `depletionChanges`. 웹 `/stock`·`/stock/[productId]`·식품 탭 전환·오늘 화면 '곧 떨어질 식품'. 단위 80건·e2e 84건, `pnpm build` 통과. 로컬 `dev:tester` 의 닭가슴살·오트밀 남은 양을 화면 확인용으로 맞췄다(4팩·5000g). 남은 것: 소진 알림 판정(결정 5건, `decisions.md` §F), 휴대폰에서 남은 양 화면·시트 확인.
- 변경(2026-11-14, DEC-081): 남은 양 화면(`/stock`·`/stock/[productId]`·탭·버린 양 시트)을 없애고 식품 카드·식품 상세에 합쳤다. `wasteQuantity`·`planned` 삭제, 차이 0 맞추기는 단위 잠금에서 제외, '기록 빠진 끼니' 는 식단표 변경일 뒤만. 단위 81건·e2e 84건, `pnpm build` 통과.
- 완료(2026-11-14, DEC-084): 소진 알림(기본 09:00, 하루 한 통, 식품별 한 번·임박에서 벗어나면 초기화)과 하루 완료 알림(마지막 기록 1시간 뒤이면서 가장 늦은 쓰는 끼니 시각 이후, 하루 한 번). 둘 다 기본 켜짐이라 배포하면 알림을 켠 계정이 바로 받는다. 마이그레이션 둘(`day_complete_notification` enum 값, `product_depletion_alerted_at` 컬럼)은 API 컨테이너 시작 때 `migrate deploy` 로 적용된다. 단위 91건·e2e 93건. 남은 것: 실기기에서 두 알림 수신 확인.
- 남은 것(2026-11-15 기준, 사용자가 쓰면서 확인): 소진 알림·하루 완료 알림 실기기 수신, PWA 마무리(실기기 검증표), cron 백업 파일 생성 확인. 재고 화면·예측·보정은 DEC-080·081 로 끝났다. 단계 3 은 §10-2.

## 10-2. 단계 3 상태 (2026-11-15)

- 착수 전 실측: 디스크 58 GB 중 12 GB(21 %), Docker 이미지 37개 7.2 GB. 사진 예산 20 GB 유지(DEC-069). VM 에 `~/diet/data/photos` 생성(uid 1000).
- 완료(1/3, DEC-086): `meal_photos` 마이그레이션, `PHOTOS_DIR`, API `POST/GET/DELETE /meal-photos`, 기록 저장의 `photoIds`, `MealRecordDto.photos`. e2e 101건.
- 완료(2/3, DEC-087): 매일 04:00 사진 정리(임시 사진 24시간·보관 일수 재계산·만료 파일 삭제·행 없는 파일), 저장 공간이 차면 업로드 거부. API 테스트 201건.
- 완료(3/3, DEC-086 "웹 화면"): 끼니 편집기·추가 간식 시트의 사진 추가·보기·삭제, 오늘 화면 썸네일. 브라우저에서 눌러 보는 확인은 사용자가 로컬에서 했다(2026-11-15).
- 배포 뒤 실기기 확인: (1) 아이폰에서 사진 보관함·카메라로 고른 사진이 올라가는지(HEIC 가 JPEG 로 넘어오는지, 안 되면 '이 사진은 올릴 수 없어요'). (2) 큰 사진(10 MB 근처)이 올라가는지 — Caddy 의 본문 제한은 사진 올리기만 11MB, 나머지는 2MB 다(`deploy/Caddyfile`). 첫 배포(2026-11-15)에서는 이 제한이 전체 2MB 로 남아 있어 2 MB 넘는 사진이 모두 413 으로 거부됐다(갤럭시 2.9 MB 사진으로 발견). (3) 저장 전에 올린 사진이 '먹었음으로 저장' 뒤 오늘 화면 카드에 보이는지, 누르면 크게 보이는지, 삭제되는지.
- 배포 때 볼 것: (1) CI 의 API 이미지 빌드 — `sharp` 네이티브 바이너리가 처음 들어간다. (2) 배포 뒤 `docker compose ... exec api sh -c 'touch /app/data/photos/.w && rm /app/data/photos/.w'` 가 오류 없이 끝나는지(볼륨 연결·쓰기 권한). (3) `docker image ls | wc -l` 로 옛 이미지가 정리됐는지(CD 가 7일 넘은 미사용 이미지를 지운다).
- 배포 다음 날 볼 것: 04:00 뒤 `docker compose logs api | grep 'daily cleanup'` 에 `photos={"drafts":…,"retentionDays":30,…}` 가 찍히는지. `photos=null` 이면 사진 정리가 실패한 것이므로 바로 위의 `photo cleanup failed` 줄을 본다.
- 다음: 단계 4 끼니 공유(`sharing-plan.md`) → §10-3.

## 10-3. 단계 4 상태 (2026-11-16)

- 단계 3 뒤 고친 것: Caddy 본문 제한(사진 올리기만 11MB), 올리기 전 브라우저에서 줄이기(DEC-088), 하루 올리기 30번 상한(DEC-089).
- 완료(공유-1a 1/2, DEC-090): `sharing_friends` 마이그레이션(`users.share_visibility`, `friend_links`, `friend_invites`), API `me/sharing`·`friend-invites`·`friends`·친구의 하루·친구 사진, e2e 10건. 새 환경 변수는 없다(초대 주소는 `WEB_ORIGIN` 으로 만든다).
- 완료(공유-1a 2/2, DEC-091): 웹 화면 S-80 친구·S-81 친구 추가·S-82 초대 수락(`/invite/[code]`, 로그인 영역 밖)·S-83 친구의 하루·S-84 공유 설정·S-10 ⑨ 친구 오늘 줄. 운영 배포·실기기 확인 완료(2026-11-17).
- 완료(공유-2a 1/2, DEC-092, 2026-11-17): `sharing_social` 마이그레이션(`meal_reactions`, `meal_comments`, `comment_likes`), 반응·댓글·댓글 좋아요 API, e2e 10건. 세 테이블은 `users`·`meal_records` 에 `ON DELETE CASCADE` 라 계정 하드 삭제 절차(§8)는 그대로다.
- 완료(공유-2a 2/2, DEC-093): 친구의 하루 끼니 카드의 반응 줄·댓글 시트, 내 끼니 카드의 받은 반응·댓글.
- 보완(DEC-094): 친구에게 공개 중이면 내 기록한 끼니마다 카드 맨 아래에 반응·댓글 줄.
- 완료(공유-2b, DEC-096): `sharing_notifications` 마이그레이션(알림 enum 값 추가만), 친구 소식 알림(반응·댓글·댓글 좋아요·친구 수락)을 요청에서 바로 발송, 설정 '친구 소식 알림'(기본 켬). 새 환경 변수 없음. VAPID 키가 있으면 `NOTIFICATIONS_ENABLED` 와 관계없이 보내지만, 일시 실패 재시도는 스케줄러가 켜져 있어야 한다.
- 완료(차단, DEC-097): 스키마·환경 변수 변경 없음. 친구 ⋮ 에서 차단, 공유 설정 '차단한 사람' 에서 해제.
- 다음: 단계 6 식사 사진 AI 추정 → §10-4.

## 10-4. 단계 6 상태 (2026-12-22)

- 착수 전 사용자가 한 일: Max 플랜 API 크레딧을 individual 조직에 연결, 로컬용 API 키 발급(`apps/api/.env`). 전용 워크스페이스는 individual 조직에 없어 만들지 않았다(DEC-108 보완).
- 완료(6a, DEC-109): `ai_estimate` 마이그레이션(`ai_usages`, `users.ai_consent_at`, `meal_outside_items.source`·`ai_edited` — 컬럼·테이블 추가뿐이라 기존 데이터에 영향 없음, API 컨테이너 시작 때 `migrate deploy` 로 적용), 환경 변수 6개(`ANTHROPIC_API_KEY`·`AI_*`, 비우면 기능이 꺼진 채로 부팅), API `GET /ai/status`·`PUT /ai/consent`·`POST /ai/meal-estimate`, 기록 저장의 `outsideItems[].source`·`aiEdited`, 매일 정리의 AI 사용량 정리. 단위 122건·e2e 178건, `pnpm typecheck`·`pnpm format:check` 통과.
- 실제 연결 확인(2026-12-21, 로컬 키, Opus 5.5 `low`): 글만 3.8초·$0.012, 음식 없는 그림 1장 1.9초·$0.020. 2026-12-22 에 화면에서 실제 음식 사진(비빔밥 1장)으로 3번 호출: 첫 추정 2.9초, 설명을 붙인 다시 추정까지 정상.
- 완료(6b, DEC-110): 웹 화면 — S-12·S-13 '사진으로 채우기', 안내·동의 시트, 다시 추정, 설정 S-75(`/settings/ai`). 스키마·환경 변수 변경 없음. 개발용 Next rewrite 프록시의 제한 시간을 90초로 늘렸다(`next.config.ts` `experimental.proxyTimeout`, 기본 30초가 `AI_TIMEOUT_MS` 60초보다 짧았다). 운영은 Caddy 가 `/api/*` 를 API 로 바로 보내므로 해당 없다.
- 완료(DEC-111, 2026-12-22): `ai_metrics` 마이그레이션(`ai_usages.photo_count`·`has_hint`·`is_retry`, `meal_outside_items.ai_name`·`ai_kcal`·`ai_carb_g`·`ai_protein_g`·`ai_fat_g` — 컬럼 추가뿐), 지시문에 사진 여러 장 규칙 한 문장, 지표 조회 §7-1. 환경 변수 변경 없음.
- 배포 전 할 일: ~~운영용 키를 발급해 VM 의 `deploy/.env` 에 `ANTHROPIC_API_KEY` 추가~~ → 2026-12-22 사용자 완료. 키가 들어 있으므로 **배포하는 순간 모든 사용자에게 'AI 사진 분석으로 메뉴 채우기' 버튼과 설정 바로가기가 보인다**(쓰려면 사용자마다 한 번 동의). 기능을 끄려면 VM `deploy/.env` 의 키를 비우고 `up -d` 한다.
- 배포 전 로컬 점검(2026-12-22, CI `verify` 와 같은 항목): OpenAPI·타입 최신, 마이그레이션 = 스키마(17개), `--frozen-lockfile`, 형식, 테스트 303건, 빌드 — 모두 통과. API 이미지 빌드(`@anthropic-ai/sdk` 가 처음 들어간다)는 `main` 에서만 돌아 미리 확인하지 못했다.
- 배포 뒤 확인: (1) Actions 의 `images`·`deploy`·헬스 확인이 초록인지. (2) `docker compose ... logs api | grep -i migrat` 에 `ai_estimate`·`ai_metrics` 두 마이그레이션이 적용됐는지. (3) 운영에서 한 번 채워 보기 — VM 에서 `api.anthropic.com` 으로 나가는 HTTPS 와 운영 키를 이 첫 호출로 확인한다. 실패하면 `logs api | grep "meal estimate"` 의 `reason`(§8 표). (4) §7-1 첫 쿼리에 그 호출이 한 줄로 잡히는지.
- 남은 것: 계량 표본 10~15끼 평가(`eval:meal`, effort·채택 기준·Haiku 비교), 키 만료일 기록(§9), 배포 뒤 아이폰 실기기 확인(사진 올리기 → 채우기 → 저장).
- 로컬 참고: `apps/api/.env` 의 VAPID 값이 일부만 채워져 있으면(공개키·개인키·주소 중 하나라도 비면) API 가 `Invalid environment: VAPID_…` 로 뜨지 않는다. 연결 확인·평가 스크립트는 푸시 설정을 보지 않으므로 그 상태에서도 돈다. `.env` 를 고치지 않고 화면을 띄워 보려면 API 를 시작하는 셸에서만 `VAPID_PUBLIC_KEY`·`VAPID_PRIVATE_KEY` 를 임시 키 쌍으로 준다(프로세스 환경 변수가 `.env` 보다 먼저다).

## 10-5. 체험 계정 상태 (2026-12-29)

- 운영에서 켬(DEC-113, §4-4): 사용자가 VM `deploy/.env` 에 `DEMO_ENABLED=true` 를 넣었다. `DEMO_TTL_HOURS`·`DEMO_MAX_ACTIVE` 는 기본값(24시간·100개).
- 밖에서 확인(2026-12-29, curl): `GET /api/v1/auth/demo` → `{"enabled":true,"ttlHours":24}`, `/demo` 200, `/login` 에 '로그인 없이 체험하기' 버튼. `POST /api/v1/auth/demo`(Origin 헤더 포함) → 303 `/` 와 쿠키, 그 쿠키로 `GET /me`·`GET /days/2026-12-29`·`/` 모두 200 이고 예시 데이터(아침 '오트밀 아침' 먹었음)가 들어 있다. 이 확인으로 체험 계정 하나가 생겼고 24시간 뒤 만료돼 다음 04:00 정리가 지운다.
- 걸린 시간: `POST` 요청부터 303 까지 2.7초(TLS 연결 포함, 한 번 잰 값). DEC-113 재검토 조건(운영에서 3초 초과)에 가깝다 — 서버 쪽 시간은 `logs api | grep "demo started"` 의 `ms=` 로 본다.
- 남은 것: 브라우저·아이폰에서 '체험 시작하기' → 띠·둘러보기 안내가 보이는지 눈으로 확인, 로그의 `demo started ... ms=` 값 확인. 체험-2·체험-3 은 제안 상태 그대로(DEC-113).

## 11. 단계 0 상태 (2026-11-05)

- 완료: 모노레포, 카카오 로그인(API 콜백·JWT 쿠키), 사용자 격리·CSRF·소프트 삭제, `/me`, `/health`, Swagger·OpenAPI 타입 생성, 마이그레이션, e2e 11건·단위 13건 통과, 로컬 API·웹 기동 확인, 실제 카카오 앱으로 로그인 확인(2026-11-05), Dockerfile·Compose·Caddyfile·CI·백업 스크립트 작성.
- 미완료(도메인·VM 구매 후): HTTPS 배포, 이미지 빌드(CI), 백업·복원 시험, 메모리 실측, 예산 견적 기록. Dockerfile·compose·백업 스크립트는 Docker가 없는 개발 PC에서 **실행해 보지 않았다**.

## 12. 첫 배포 결과 (2026-11-07)

- VM: Lightsail `ap-southeast-2`(시드니) 2GB, 고정 IP `16.179.16.224`. 서울 리전으로는 옮기지 않기로 함(사용자 결정, 2026-11-07). 한국→시드니 왕복 지연 약 130ms 는 감수한다.
- CD: run `42354235785`(커밋 `be5b0e3`)의 `deploy` job 이 secret 등록 뒤 Re-run 으로 성공. 이후 `main` push 마다 자동 배포.
- 외부 확인(2026-11-07 08:41 UTC): `/api/v1/health` → `{"status":"ok","db":"ok"}`, `/` → 307 `/login`, `http://` → 308 https, `www` → 301 apex, 인증서 Let's Encrypt(`CN=kkinilog.com`, 만료 2027-02-05, 자동 갱신), HSTS·nosniff 헤더 확인.
- 카카오 콘솔 운영 Redirect URI·플랫폼 등록 완료(2026-11-07). 메모리 실측은 §7 표.
- ~~남은 것: `scripts/backup.sh` 1회 + 복원 시험(§5), cron 등록.~~ → 2026-11-15 완료(§13). 단계 0 완료 조건(배포·HTTPS·백업 복원 확인)이 닫혔다.

## 13. 백업·복원 시험 결과 (2026-11-15)

- 첫 실행에서 두 가지가 드러나 고쳤다(DEC-085, 커밋 `bc94772`): 스크립트에 실행 권한이 없었고, age 가 환경 변수 암호를 읽지 않아 자동 생성 암호로 암호화했다(그 파일은 삭제). 암호 방식을 age 키 쌍으로 바꿨다.
- 백업: `./scripts/backup.sh` → `backups/diet-20261115T054539Z.sql.gz.age`.
- 복원: `TARGET_DB=diet_restore_test ./scripts/restore.sh <파일>` → 테이블 20개(`_prisma_migrations` 포함) 복원.
- 대조: 운영 DB 와 복원 DB 의 행 수가 일치했다 — users 2, products 13, meal_records 36, meal_item_snapshots 13, stock_movements 29, weight_records 6, day_completions 5, `SUM(stock_movements.delta)` 1425.800.
- 정리: 시험 DB 삭제, 서버의 비밀 키 파일 삭제. 비밀 키는 사용자 PC 에 보관(한 곳뿐이라 한 벌 더 두기를 권함).
- cron 등록: `10 18 * * *`(매일 03:10 KST), 로그 `/home/ubuntu/diet-backup.log`. **cron 으로 실제 파일이 생기는지는 아직 확인하지 않았다**(2026-11-16 이후 `ls -lh ~/diet/backups/` 와 로그로 확인).
- 미충족: 외부 저장소(`BACKUP_REMOTE`)가 없어 백업이 VM 디스크에만 있다(DEC-014 의 'VM 외부 보관'). 그때까지는 가끔 PC 로 내려받는다(§5).
