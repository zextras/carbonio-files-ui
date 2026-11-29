/*
 * SPDX-FileCopyrightText: 2026 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import { debounce } from 'lodash';

import { QUOTA_CHANGED_EVENT } from '../../constants';

export const REFRESH_QUOTA_DEBOUNCE_TIME = 2000;

export const debouncedRefreshQuota = debounce((): void => {
	window.dispatchEvent(new CustomEvent(QUOTA_CHANGED_EVENT));
}, REFRESH_QUOTA_DEBOUNCE_TIME);
