import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { MEAL_SLOTS, SLOT_LABELS, type MealSlot } from '@diet/shared';
import { apiGet, type Schemas } from '@/lib/api';
import { addDays, dateLabel } from '@/lib/format';
import { Page, Section } from '@/components/shell/page';
import { SetupGuide } from '@/components/shell/setup-guide';
import { buttonClasses } from '@/components/ui/button';
import { NutritionSummary } from './nutrition-summary';
import { SlotCard } from './slot-card';
import { ExtrasPanel } from './extras-panel';
import { AddMealMenu } from './add-meal-menu';
import { WeightQuick } from './weight-quick';
import { DayComplete } from './day-complete';
import { InstallBanner } from '@/components/pwa/install-banner';
import { PushBanner } from '@/components/pwa/push-banner';
import { StockRow } from '@/components/stock/stock-row';
import { FriendsToday } from '@/components/friends/friends-today';
import type { Friend } from '@/lib/friends';

/** 오늘 홈 (S-10 ①~⑧). ⑦ 곧 떨어질 식품은 소진 임박만 보이고 없으면 숨긴다 (DEC-080 13) */
export async function DayScreen({
  date,
  today,
  meId,
  openExtra = false,
  notice,
}: {
  date: string;
  today: string;
  /** 내 끼니의 댓글 경로에 쓴다 (DEC-092) */
  meId: string;
  /** '+ 식사 추가 → 추가 간식' 으로 들어왔을 때 간식 시트를 열어 둔다 */
  openExtra?: boolean;
  /** 화면 맨 위 안내(체험 계정의 둘러보기 안내, DEC-113) */
  notice?: React.ReactNode;
}) {
  // ⑨ 친구 오늘 줄은 오늘 화면에서만 (sharing-plan §7)
  const [day, socials, sharing, friends] = await Promise.all([
    apiGet<Schemas['DayDto']>(`/days/${date}`),
    // 친구가 남긴 반응·댓글 수 (DEC-092)
    apiGet<Schemas['RecordSocialDto'][]>(`/days/${date}/social`),
    apiGet<Schemas['SharingSettingsDto']>('/me/sharing'),
    date === today ? apiGet<Friend[]>('/friends') : Promise.resolve<Friend[]>([]),
  ]);
  // 친구에게 공개 중이면 기록한 끼니마다 맨 아래에 반응·댓글 줄을 둔다(SNS 게시물처럼).
  // 나만 보기면 볼 사람이 없으니 이미 받은 반응·댓글이 있는 끼니에만 (DEC-094)
  const isPublic = sharing.visibility === 'friends';
  const social = new Map(
    socials
      .filter((s) => isPublic || s.reactions.length > 0 || s.commentCount > 0)
      .map((s) => [s.recordId, s]),
  );
  const socialOf = (id: string | null) => ({ meId, social: id ? social.get(id) : undefined });
  const link = (d: string) => (d === today ? '/' : `/day/${d}`);
  const dayHref = link(date);
  // 식단·기록 있는 끼니를 먼저, 미기록 자유 끼니는 뒤에 흐리게 (D-18·D-20)
  const planned = day.slots.filter((s) => s.planType !== 'none' || s.status !== 'unrecorded');
  const free = day.slots.filter((s) => s.planType === 'none' && s.status === 'unrecorded');
  // 카드가 없는 끼니 = 설정에서 숨긴 끼니(기록 없음). '+ 식사 추가' 에서만 들어간다
  const shown = new Set(day.slots.map((s) => s.slot));
  const hidden = MEAL_SLOTS.filter((s) => !shown.has(s)) as MealSlot[];

  return (
    <Page
      title={
        <span className="flex items-center gap-1">
          <Link
            href={link(addDays(date, -1))}
            aria-label="어제"
            className="rounded-md p-1 text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="size-5" />
          </Link>
          <span>{day.isToday ? '오늘' : dateLabel(date)}</span>
          <Link
            href={link(addDays(date, 1))}
            aria-label="내일"
            className="rounded-md p-1 text-muted-foreground hover:text-foreground"
          >
            <ChevronRight className="size-5" />
          </Link>
        </span>
      }
      actions={
        <>
          {!day.isToday ? (
            <Link href="/" className={buttonClasses('ghost', 'default', 'h-8 px-2 text-xs')}>
              오늘로
            </Link>
          ) : null}
          <Link
            href="/plans/calendar"
            className={buttonClasses('outline', 'default', 'h-8 px-2 text-xs')}
          >
            캘린더
          </Link>
        </>
      }
    >
      {day.isToday ? (
        <p className="-mt-2 text-sm text-muted-foreground">{dateLabel(date)}</p>
      ) : null}

      {day.isToday ? (
        <>
          <InstallBanner />
          <PushBanner />
        </>
      ) : null}

      {notice}

      <FriendsToday friends={friends} />

      <SetupGuide />

      <NutritionSummary nutrition={day.nutrition} />

      <Section
        title="식사"
        actions={<AddMealMenu date={date} dayHref={dayHref} hiddenSlots={hidden} />}
      >
        {planned.map((s) => (
          <SlotCard
            key={s.slot}
            record={s}
            date={date}
            highlight={day.nextSlot === s.slot}
            {...socialOf(s.id)}
          />
        ))}
        {planned.length === 0 && free.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            이 날 보이는 끼니가 없습니다. 설정의 &apos;쓰는 끼니&apos; 를 확인하거나 &apos;식사
            추가&apos; 로 기록하세요.
          </p>
        ) : null}
        {day.nextSlot ? (
          <p className="text-xs text-muted-foreground">다음 식사: {SLOT_LABELS[day.nextSlot]}</p>
        ) : null}
        {free.map((s) => (
          <SlotCard key={s.slot} record={s} date={date} highlight={false} {...socialOf(s.id)} />
        ))}
      </Section>

      <ExtrasPanel
        date={date}
        dayHref={dayHref}
        extras={day.extras}
        initialOpen={openExtra}
        meId={meId}
        socials={[...social.values()]}
      />

      {day.depleting.length > 0 ? (
        <Section
          title="곧 떨어질 식품"
          actions={
            <Link href="/products" className="text-xs text-accent-foreground">
              식품 보기
            </Link>
          }
        >
          {day.depleting.map((item) => (
            <StockRow key={item.productId} item={item} />
          ))}
        </Section>
      ) : null}

      <Section title="체중">
        <WeightQuick date={date} weight={day.weight} />
      </Section>

      <Section title="하루 완료">
        <DayComplete date={date} check={day.completionCheck} completion={day.completion} />
      </Section>

      {day.hasOverride ? (
        <p className="text-xs text-muted-foreground">이 날은 날짜 예외가 적용됨</p>
      ) : null}
    </Page>
  );
}
