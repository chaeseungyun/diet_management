'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { PHOTO_MAX_PER_RECORD, formatQuantity, type StockUnit } from '@diet/shared';
import type { Schemas } from '@/lib/api';
import { api, newIdempotencyKey } from '@/lib/client';
import { Section } from '@/components/shell/page';
import { Button } from '@/components/ui/button';
import { Card, EmptyState } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/input';
import { StatusBanner, useStatus } from '@/components/ui/status';
import { ProductPicker, type ProductDto } from '@/components/products/product-picker';
import {
  OutsideItemsInput,
  emptyOutsideLine,
  outsideLinesBody,
  outsideLinesProblem,
  outsideLinesTouched,
  type OutsideLine,
} from './outside-items-input';
import { MealPhotos, discardDraftPhotos, type MealPhoto } from './meal-photos';
import { MealEstimate } from './meal-estimate';
import { MealSocial, type RecordSocial } from '@/components/friends/meal-social';

type Record = Schemas['MealRecordDto'];

/** 목록 한 줄의 영양 요약. 열량이 없으면 '열량 미확인', 일부만 있으면 표시 */
function nutritionLine(n: Record['nutrition']): string {
  if (n.missing > 0 && n.kcal === 0 && n.carbG === 0 && n.proteinG === 0 && n.fatG === 0)
    return '영양 미확인';
  const macros = `탄 ${Math.round(n.carbG)} · 단 ${Math.round(n.proteinG)} · 지 ${Math.round(n.fatG)}g`;
  return `${Math.round(n.kcal)} kcal · ${macros}${n.missing > 0 ? ' (일부 미확인)' : ''}`;
}

/** S-10 ④ 추가 간식 목록 + S-13 입력 시트 (slot=extra, D-10). 진입은 식사 섹션의 '+ 식사 추가' (D-20) */
export function ExtrasPanel({
  date,
  dayHref,
  extras,
  initialOpen = false,
  meId,
  socials,
}: {
  meId: string;
  /** 반응·댓글 줄을 둘 기록만 (DEC-092·094) */
  socials: RecordSocial[];
  date: string;
  /** 이 날의 오늘 화면 경로. 시트를 닫을 때 ?extra=1 을 지우는 데 쓴다 */
  dayHref: string;
  extras: Record[];
  /** '+ 식사 추가 → 추가 간식'(?extra=1) 으로 들어왔을 때 시트를 연다 */
  initialOpen?: boolean;
}) {
  const router = useRouter();
  const { status, run } = useStatus();
  const [open, setOpen] = useState(initialOpen);
  // 같은 페이지 안에서 ?extra=1 로 이동하면 컴포넌트가 유지되므로 prop 변화로 연다
  useEffect(() => {
    if (initialOpen) setOpen(true);
  }, [initialOpen]);

  function close() {
    // AI 가 사진을 분석하는 중에 닫으면 늦게 온 결과는 버린다(MealEstimate 가 화면을 떠난 것을 안다)
    // 저장하지 않고 닫으면 올려 둔 임시 사진을 지운다
    discardDraftPhotos(photos);
    setPhotos([]);
    setOpen(false);
    if (initialOpen) router.replace(dayHref, { scroll: false });
  }
  const [product, setProduct] = useState<ProductDto | null>(null);
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState<StockUnit>('g');
  const [outside, setOutside] = useState(false);
  const [lines, setLines] = useState<OutsideLine[]>(() => [emptyOutsideLine()]);
  // 시트에서 올린 임시 사진. 저장의 photoIds 로 붙인다 (DEC-086)
  const [photos, setPhotos] = useState<MealPhoto[]>([]);
  const [uploading, setUploading] = useState(false);
  // AI 가 사진을 분석하는 중에는 저장·유형 전환을 막는다 (DEC-110)
  const [estimating, setEstimating] = useState(false);
  const [saving, setSaving] = useState(false);

  function reset() {
    setProduct(null);
    setQuantity('');
    setOutside(false);
    setLines([emptyOutsideLine()]);
  }

  async function save() {
    const photoIds = photos.map((p) => p.id);
    const body = outside
      ? {
          photoIds,
          status: 'eaten',
          kind: 'outside',
          outsideItems: outsideLinesBody(lines),
        }
      : {
          photoIds,
          status: 'eaten',
          kind: 'home',
          items: product
            ? [{ productId: product.id, quantity: quantity === '' ? null : Number(quantity), unit }]
            : [],
        };
    setSaving(true);
    try {
      await run(
        () =>
          api('POST', `/meal-records/${date}/extra`, body, { idempotencyKey: newIdempotencyKey() }),
        '추가 간식 저장',
      );
      // 사진은 기록에 붙었다. close 가 임시 사진으로 보고 지우지 않게 먼저 비운다
      setPhotos([]);
      setOpen(false);
      if (initialOpen) router.replace(dayHref, { scroll: false });
      reset();
      router.refresh();
    } catch {
      // 배너
    } finally {
      setSaving(false);
    }
  }

  // 사진 영역. 식단 외 식사에서는 AI 추정 버튼 바로 위에, 내 식품에서는 수량 아래에 둔다.
  // key 가 같아 유형을 바꿔 자리가 옮겨져도 올리는 중인 사진이 유지된다
  const photoSection = (
    <div key="photos" className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">사진 (최대 {PHOTO_MAX_PER_RECORD}장)</h3>
      <MealPhotos
        photos={photos}
        edit={{ recordId: null, onChange: setPhotos, onBusy: setUploading }}
      />
    </div>
  );

  async function remove(id: string) {
    try {
      await run(
        () => api('DELETE', `/meal-records/${date}/extra/${id}`),
        '삭제됨 (남은 양 되돌림, 사진도 삭제)',
      );
      router.refresh();
    } catch {
      // 배너
    }
  }

  return (
    <Section title="추가 간식">
      <StatusBanner status={status} />
      {extras.length === 0 ? (
        <EmptyState>추가 간식 없음. 위 &apos;식사 추가&apos; 에서 넣습니다.</EmptyState>
      ) : (
        extras.map((x) => (
          <Card key={x.id} className="flex flex-col gap-2 p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate">
                  {x.kind === 'outside'
                    ? `식단 외 · ${x.outsideItems.map((o) => o.name).join(', ')}`
                    : x.items
                        .map(
                          (i) =>
                            `${i.productName} ${formatQuantity(i.actualQuantity)}${i.displayUnit}`,
                        )
                        .join(', ')}
                </p>
                <p className="text-xs text-muted-foreground">
                  {nutritionLine(x.nutrition)}
                  {x.stockCheckNeeded ? ' · 남은 양 확인 필요' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => x.id && remove(x.id)}
                aria-label="삭제"
                className="rounded-md p-1 text-muted-foreground hover:text-destructive"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
            <MealPhotos
              photos={x.photos}
              compact
              edit={{ recordId: x.id, onChange: () => router.refresh() }}
            />
            {socials
              .filter((s) => s.recordId === x.id)
              .map((s) => (
                <MealSocial key={s.recordId} ownerId={meId} social={s} canReact={false} />
              ))}
          </Card>
        ))
      )}

      <Dialog open={open} onClose={close} title="추가 간식">
        <div className="flex gap-2 text-sm">
          <Button
            variant={outside ? 'outline' : 'default'}
            className="h-8 flex-1 text-xs"
            disabled={estimating}
            onClick={() => setOutside(false)}
          >
            내 식품
          </Button>
          <Button
            variant={outside ? 'default' : 'outline'}
            className="h-8 flex-1 text-xs"
            onClick={() => setOutside(true)}
          >
            식단 외 식사
          </Button>
        </div>
        {outside ? photoSection : null}
        {outside ? (
          <MealEstimate
            photos={photos}
            lines={lines}
            onFill={setLines}
            disabled={uploading || saving}
            onBusy={setEstimating}
          />
        ) : null}
        {outside ? (
          <>
            <OutsideItemsInput lines={lines} onChange={setLines} idPrefix="extra" />
            {outsideLinesTouched(lines) && outsideLinesProblem(lines) ? (
              <p className="text-xs text-destructive">{outsideLinesProblem(lines)}</p>
            ) : null}
          </>
        ) : product ? (
          <>
            <p className="text-sm">
              {product.name}{' '}
              <button
                type="button"
                className="text-xs text-accent-foreground underline"
                onClick={() => setProduct(null)}
              >
                변경
              </button>
            </p>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <Field label="수량" htmlFor="extra-qty">
                <Input
                  id="extra-qty"
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </Field>
              <Field label="단위" htmlFor="extra-unit">
                <Select
                  id="extra-unit"
                  value={unit}
                  onChange={(e) => setUnit(e.target.value as StockUnit)}
                >
                  {product.allowedUnits.map((u) => (
                    <option key={u} value={u}>
                      {u === 'ea' ? (product.unitLabel ?? '개') : u}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          </>
        ) : (
          <ProductPicker
            autoFocus
            onPick={(p) => {
              setProduct(p);
              setUnit(p.stockUnit);
              if (!p.isStockTracked && p.defaultServingAmount !== null)
                setQuantity(String(p.defaultServingAmount));
            }}
          />
        )}
        {!outside && product ? photoSection : null}
        <Button
          onClick={save}
          disabled={
            uploading ||
            estimating ||
            saving ||
            (outside ? outsideLinesProblem(lines) !== null : !product)
          }
        >
          {uploading ? '사진 올리는 중…' : estimating ? 'AI 분석 중…' : '저장'}
        </Button>
      </Dialog>
    </Section>
  );
}
