import React from 'react';
import type { CSSProperties } from 'react';
import { Trans, useTranslation } from 'react-i18next';

import { Button } from '@actual-app/components/button';
import { styles } from '@actual-app/components/styles';
import { theme } from '@actual-app/components/theme';
import { Tooltip } from '@actual-app/components/tooltip';
import { View } from '@actual-app/components/view';
import * as monthUtils from '@actual-app/core/shared/months';

import { FinancialText } from '#components/FinancialText';
import { useFeatureFlag } from '#hooks/useFeatureFlag';
import { useFormat } from '#hooks/useFormat';
import { useLocale } from '#hooks/useLocale';
import { useSheetValue } from '#hooks/useSheetValue';
import { useUndo } from '#hooks/useUndo';
import type { Binding } from '#spreadsheet';

import { getGoalDifference } from './util';

type UnderfundedTotalProps = {
  binding: Binding<'envelope-budget' | 'tracking-budget', 'total-underfunded'>;
  month: string;
  onBudgetAction: (month: string, action: string) => void;
  style?: CSSProperties;
};

/**
 * How much the month's categories still need to meet their goals, with a
 * button that budgets exactly that. Shown only while something is short.
 */
export function UnderfundedTotal({
  binding,
  month,
  onBudgetAction,
  style,
}: UnderfundedTotalProps) {
  const { t } = useTranslation();
  const format = useFormat();
  const locale = useLocale();
  const { showUndoNotification } = useUndo();
  const isGoalTemplatesEnabled = useFeatureFlag('goalTemplatesEnabled');
  const underfunded = useSheetValue(binding) ?? 0;

  // Compare as displayed, like the category goal status
  if (
    !isGoalTemplatesEnabled ||
    getGoalDifference(underfunded, 0, format.currency.decimalPlaces) <= 0
  ) {
    return null;
  }

  const displayMonth = monthUtils.format(month, "MMMM ''yy", locale);

  return (
    <View
      data-testid="underfunded-total"
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        ...styles.smallText,
        ...style,
      }}
    >
      <Tooltip
        content={t(
          'What categories with a goal still need this month to be fully funded',
        )}
        placement="bottom"
        style={{ ...styles.tooltip, maxWidth: 220 }}
      >
        <View style={{ flexDirection: 'row', gap: 4 }}>
          <Trans>Underfunded</Trans>
          <FinancialText
            style={{ fontWeight: 600, color: theme.templateNumberUnderFunded }}
          >
            {format(underfunded, 'financial')}
          </FinancialText>
        </View>
      </Tooltip>
      <Button
        variant="bare"
        style={{ padding: '2px 6px', ...styles.smallText }}
        onPress={() => {
          onBudgetAction(month, 'fund-underfunded');
          showUndoNotification({
            message: t(
              'Categories short of their goal in {{displayMonth}} have been funded.',
              { displayMonth },
            ),
          });
        }}
      >
        <Trans>Fund</Trans>
      </Button>
    </View>
  );
}
