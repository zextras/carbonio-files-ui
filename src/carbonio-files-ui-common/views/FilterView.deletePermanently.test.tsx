/*
 * SPDX-FileCopyrightText: 2022 Zextras <https://www.zextras.com>
 *
 * SPDX-License-Identifier: AGPL-3.0-only
 */
import React from 'react';

import { act, waitFor, waitForElementToBeRemoved } from '@testing-library/react';
import { forEach, map, last } from 'lodash';
import { graphql, HttpResponse } from 'msw';
import { Route, Routes } from 'react-router-dom';

import FilterView from './FilterView';
import server from '../../mocks/server';
import { FILTER_TYPE, INTERNAL_PATH, NODES_LOAD_LIMIT, ROOTS } from '../constants';
import { ACTION_REGEXP, ICON_REGEXP, SELECTORS } from '../constants/test';
import { populateFile, populateNodePage, populateNodes } from '../mocks/mockUtils';
import {
	generateError,
	setup,
	selectNodes,
	screen,
	spyOnQuotaChangedEvent,
	within
} from '../tests/utils';
import { Resolvers } from '../types/graphql/resolvers-types';
import {
	DeleteNodesDocument,
	DeleteNodesMutation,
	DeleteNodesMutationVariables,
	FindNodesDocument,
	FindNodesQuery,
	FindNodesQueryVariables
} from '../types/graphql/types';
import { REFRESH_QUOTA_DEBOUNCE_TIME } from '../utils/quotaUtils';
import { mockDeletePermanently, mockErrorResolver, mockFindNodes } from '../utils/resolverMocks';

vi.mock('./components/VirtualizedNodeListItem');

describe('Filter View', () => {
	describe('Delete Permanently', () => {
		describe('Selection Mode', () => {
			test('Delete Permanently remove selected items from the filter list', async () => {
				const currentFilter = populateNodes(3);
				forEach(currentFilter, (mockedNode) => {
					mockedNode.rootId = ROOTS.TRASH;
				});

				currentFilter[0].permissions.can_write_folder = true;
				currentFilter[0].permissions.can_write_file = true;
				currentFilter[0].permissions.can_delete = true;

				const nodesIdsToDeletePermanently = [currentFilter[0].id];

				const mocks = {
					Query: {
						findNodes: mockFindNodes(currentFilter)
					},
					Mutation: {
						deleteNodes: mockDeletePermanently(nodesIdsToDeletePermanently)
					}
				} satisfies Partial<Resolvers>;

				const { user } = setup(
					<Routes>
						<Route path={`filter/:filter?`} element={<FilterView />} />
					</Routes>,
					{
						mocks,
						initialRouterEntries: [`/${INTERNAL_PATH.FILTER}${FILTER_TYPE.myTrash}`]
					}
				);

				// wait for the load to be completed
				await waitForElementToBeRemoved(screen.queryByTestId(ICON_REGEXP.queryLoading));
				// activate selection mode by selecting items
				await selectNodes(nodesIdsToDeletePermanently, user);
				// check that all wanted items are selected
				expect(screen.getByTestId(SELECTORS.checkedAvatar)).toBeInTheDocument();

				const element = await screen.findByText(currentFilter[0].name);

				const selectionModeActiveListHeader = screen.getByTestId(SELECTORS.listHeaderSelectionMode);

				const deletePermanentlyIcon = within(selectionModeActiveListHeader).getByRoleWithIcon(
					'button',
					{ icon: ICON_REGEXP.deletePermanently }
				);
				expect(deletePermanentlyIcon).toBeVisible();
				expect(deletePermanentlyIcon).toBeEnabled();

				await user.click(deletePermanentlyIcon);

				const confirmButton = await screen.findByRole('button', { name: /delete permanently/i });
				act(() => {
					// run timers of modal
					vi.advanceTimersToNextTimer();
				});
				await user.click(confirmButton);
				await screen.findByText(/^success$/i);
				expect(confirmButton).not.toBeInTheDocument();

				expect(element).not.toBeInTheDocument();
				expect(screen.queryByTestId(SELECTORS.uncheckedAvatar)).not.toBeInTheDocument();
				expect(screen.getAllByTestId(SELECTORS.nodeAvatar)).toHaveLength(2);
			});

			test('Delete Permanently is hidden if not all nodes are trashed', async () => {
				const currentFilter = populateNodes(3);
				forEach(currentFilter, (mockedNode) => {
					mockedNode.flagged = true;
				});

				currentFilter[0].permissions.can_write_folder = true;
				currentFilter[0].permissions.can_write_file = true;
				currentFilter[0].rootId = ROOTS.LOCAL_ROOT;

				currentFilter[1].permissions.can_write_folder = true;
				currentFilter[1].permissions.can_write_file = true;
				currentFilter[1].rootId = ROOTS.TRASH;

				const nodesIdsToDeletePermanently = [currentFilter[0].id, currentFilter[1].id];

				const mocks = {
					Query: {
						findNodes: mockFindNodes(currentFilter)
					}
				} satisfies Partial<Resolvers>;
				const { user } = setup(
					<Routes>
						<Route path={`filter/:filter`} element={<FilterView />} />
					</Routes>,
					{
						mocks,
						initialRouterEntries: [`/${INTERNAL_PATH.FILTER}${FILTER_TYPE.flagged}`]
					}
				);

				// wait for the load to be completed
				await waitForElementToBeRemoved(screen.queryByTestId(ICON_REGEXP.queryLoading));
				// activate selection mode by selecting items
				await selectNodes(nodesIdsToDeletePermanently, user);
				// check that all wanted items are selected
				expect(screen.getAllByTestId(SELECTORS.checkedAvatar)).toHaveLength(2);

				const selectionModeActiveListHeader = screen.getByTestId(SELECTORS.listHeaderSelectionMode);

				const restoreIcon = within(selectionModeActiveListHeader).queryByTestId(
					ICON_REGEXP.restore
				);
				expect(restoreIcon).not.toBeInTheDocument();

				const trashIcon = within(selectionModeActiveListHeader).queryByTestId(ICON_REGEXP.trash);
				expect(trashIcon).not.toBeInTheDocument();

				const deletePermanentlyIcon = within(selectionModeActiveListHeader).queryByTestId(
					ICON_REGEXP.deletePermanently
				);
				expect(deletePermanentlyIcon).not.toBeInTheDocument();

				const moreIcon = within(selectionModeActiveListHeader).queryByTestId(
					ICON_REGEXP.moreVertical
				);
				expect(moreIcon).not.toBeInTheDocument();
			});
		});

		describe('Contextual Menu', () => {
			test('Delete Permanently is hidden if the node is not trashed', async () => {
				const node = populateFile();
				node.permissions.can_write_file = true;
				node.rootId = ROOTS.LOCAL_ROOT;

				const mocks = {
					Query: {
						findNodes: mockFindNodes([node])
					}
				} satisfies Partial<Resolvers>;

				const { user } = setup(
					<Routes>
						<Route path={`filter/:filter`} element={<FilterView />} />
					</Routes>,
					{
						mocks,
						initialRouterEntries: [`/${INTERNAL_PATH.FILTER}${FILTER_TYPE.flagged}`]
					}
				);

				// wait for the load to be completed
				await waitForElementToBeRemoved(screen.queryByTestId(ICON_REGEXP.queryLoading));

				// right click to open contextual menu
				const nodeItem = screen.getByTestId(SELECTORS.nodeItem(node.id));
				await user.rightClick(nodeItem);
				const renameAction = await screen.findByText(ACTION_REGEXP.rename);
				expect(renameAction).toBeVisible();
				const moveToTrashAction = await screen.findByText(ACTION_REGEXP.moveToTrash);
				expect(moveToTrashAction).toBeVisible();
				const deletePermanentlyAction = screen.queryByText(ACTION_REGEXP.deletePermanently);
				expect(deletePermanentlyAction).not.toBeInTheDocument();
			});
		});

		describe('Quota refresh', () => {
			function populateTrashedNodes(length: number): ReturnType<typeof populateNodes> {
				const nodes = populateNodes(length);
				forEach(nodes, (node) => {
					node.rootId = ROOTS.TRASH;
					node.permissions.can_delete = true;
				});
				return nodes;
			}

			function setupTrash(mocks?: Partial<Resolvers>): ReturnType<typeof setup> {
				return setup(
					<Routes>
						<Route path={`filter/:filter`} element={<FilterView />} />
					</Routes>,
					{
						mocks,
						initialRouterEntries: [`/${INTERNAL_PATH.FILTER}${FILTER_TYPE.myTrash}`]
					}
				);
			}

			async function deleteSelectedNodesPermanently(
				user: ReturnType<typeof setup>['user']
			): Promise<void> {
				await user.click(
					screen.getByRoleWithIcon('button', { icon: ICON_REGEXP.deletePermanently })
				);
				await user.click(
					await screen.findByRole('button', { name: ACTION_REGEXP.deletePermanently })
				);
			}

			async function deleteNodePermanentlyFromContextualMenu(
				nodeId: string,
				user: ReturnType<typeof setup>['user']
			): Promise<void> {
				await user.rightClick(screen.getByTestId(SELECTORS.nodeItem(nodeId)));
				await user.click(await screen.findByText(ACTION_REGEXP.deletePermanently));
				await user.click(
					await screen.findByRole('button', { name: ACTION_REGEXP.deletePermanently })
				);
			}

			it('should dispatch the quota changed event once, after the debounce, when nodes are deleted permanently', async () => {
				const nodes = populateTrashedNodes(3);
				const nodesIdsToDelete = [nodes[0].id, nodes[1].id];
				const mocks = {
					Query: {
						findNodes: mockFindNodes(nodes)
					},
					Mutation: {
						deleteNodes: mockDeletePermanently(nodesIdsToDelete)
					}
				} satisfies Partial<Resolvers>;
				const countQuotaChangedEvents = spyOnQuotaChangedEvent();
				const { user } = setupTrash(mocks);
				await screen.findByText(nodes[0].name);
				await selectNodes(nodesIdsToDelete, user);
				await deleteSelectedNodesPermanently(user);
				await screen.findByText(/^success$/i);
				expect(countQuotaChangedEvents()).toBe(0);
				await act(async () => {
					await vi.advanceTimersByTimeAsync(REFRESH_QUOTA_DEBOUNCE_TIME);
				});
				expect(countQuotaChangedEvents()).toBe(1);
			});

			it('should dispatch a single quota changed event for deletions done within the debounce time', async () => {
				const nodes = populateTrashedNodes(3);
				const mocks = {
					Query: {
						findNodes: mockFindNodes(nodes)
					},
					Mutation: {
						deleteNodes: mockDeletePermanently([nodes[0].id], [nodes[1].id])
					}
				} satisfies Partial<Resolvers>;
				const countQuotaChangedEvents = spyOnQuotaChangedEvent();
				const { user } = setupTrash(mocks);
				await screen.findByText(nodes[0].name);
				await deleteNodePermanentlyFromContextualMenu(nodes[0].id, user);
				await waitFor(() => expect(screen.queryByText(nodes[0].name)).not.toBeInTheDocument());
				await deleteNodePermanentlyFromContextualMenu(nodes[1].id, user);
				await waitFor(() => expect(screen.queryByText(nodes[1].name)).not.toBeInTheDocument());
				await act(async () => {
					await vi.advanceTimersByTimeAsync(REFRESH_QUOTA_DEBOUNCE_TIME);
				});
				expect(countQuotaChangedEvents()).toBe(1);
			});

			it('should not dispatch the quota changed event if the deletion fails', async () => {
				const nodes = populateTrashedNodes(2);
				const mocks = {
					Query: {
						findNodes: mockFindNodes(nodes)
					},
					Mutation: {
						deleteNodes: mockErrorResolver(generateError('Delete permanently failed'))
					}
				} satisfies Partial<Resolvers>;
				const countQuotaChangedEvents = spyOnQuotaChangedEvent();
				const { user } = setupTrash(mocks);
				await screen.findByText(nodes[0].name);
				await selectNodes([nodes[0].id], user);
				await deleteSelectedNodesPermanently(user);
				await act(async () => {
					await vi.advanceTimersByTimeAsync(REFRESH_QUOTA_DEBOUNCE_TIME);
				});
				// the optimistic removal is rolled back once the mutation fails
				expect(screen.getByText(nodes[0].name)).toBeVisible();
				expect(countQuotaChangedEvents()).toBe(0);
			});

			it('should dispatch the quota changed event if only some nodes are deleted', async () => {
				const nodes = populateTrashedNodes(3);
				server.use(
					graphql.query<FindNodesQuery, FindNodesQueryVariables>(FindNodesDocument, () =>
						HttpResponse.json({ data: { findNodes: populateNodePage(nodes) } })
					),
					graphql.mutation<DeleteNodesMutation, DeleteNodesMutationVariables>(
						DeleteNodesDocument,
						() =>
							HttpResponse.json({
								data: {
									deleteNodes: [nodes[0].id]
								},
								errors: [
									generateError('Delete permanently failed', { operationName: 'deleteNodes' })
								]
							})
					)
				);
				const countQuotaChangedEvents = spyOnQuotaChangedEvent();
				const { user } = setupTrash();
				await screen.findByText(nodes[0].name);
				await selectNodes([nodes[0].id, nodes[1].id], user);
				await deleteSelectedNodesPermanently(user);
				await waitFor(() => expect(screen.queryByText(nodes[0].name)).not.toBeInTheDocument());
				await act(async () => {
					await vi.advanceTimersByTimeAsync(REFRESH_QUOTA_DEBOUNCE_TIME);
				});
				expect(countQuotaChangedEvents()).toBe(1);
			});
		});

		test('refetch trash filter if not all pages are loaded and all nodes are deleted permanently', async () => {
			const firstPage = populateNodes(NODES_LOAD_LIMIT);
			forEach(firstPage, (mockedNode) => {
				mockedNode.rootId = ROOTS.TRASH;
				mockedNode.permissions.can_delete = true;
			});
			const secondPage = populateNodes(NODES_LOAD_LIMIT);
			forEach(secondPage, (mockedNode) => {
				mockedNode.rootId = ROOTS.TRASH;
				mockedNode.permissions.can_delete = true;
			});
			const nodesToDelete = map(firstPage, (node) => node.id);

			const mocks = {
				Query: {
					findNodes: mockFindNodes(firstPage, secondPage)
				},
				Mutation: {
					deleteNodes: mockDeletePermanently(nodesToDelete)
				}
			} satisfies Partial<Resolvers>;

			const { user } = setup(
				<Routes>
					<Route path={`filter/:filter`} element={<FilterView />} />
				</Routes>,
				{
					mocks,
					initialRouterEntries: [`/${INTERNAL_PATH.FILTER}${FILTER_TYPE.myTrash}`]
				}
			);

			await screen.findByText(firstPage[0].name);
			expect(screen.getByText(firstPage[0].name)).toBeVisible();
			expect(screen.getByText(last(firstPage)!.name)).toBeVisible();
			expect(screen.queryByText(secondPage[0].name)).not.toBeInTheDocument();

			// select all loaded nodes
			await selectNodes(nodesToDelete, user);
			// check that all wanted items are selected
			expect(screen.getAllByTestId(SELECTORS.checkedAvatar)).toHaveLength(firstPage.length);

			const deletePermanentlyAction = await screen.findByRoleWithIcon('button', {
				icon: ICON_REGEXP.deletePermanently
			});
			expect(deletePermanentlyAction).toBeVisible();
			expect(deletePermanentlyAction).toBeEnabled();
			await user.click(deletePermanentlyAction);
			const confirmDeleteButton = await screen.findByRole('button', {
				name: ACTION_REGEXP.deletePermanently
			});
			await user.click(confirmDeleteButton);
			await waitFor(() => expect(screen.queryByText(firstPage[0].name)).not.toBeInTheDocument());
			await screen.findByText(/^success$/i);
			await screen.findByText(secondPage[0].name);
			expect(screen.getByText(secondPage[0].name)).toBeVisible();
			expect(screen.queryByText(firstPage[0].name)).not.toBeInTheDocument();
			expect(screen.queryByText(last(firstPage)!.name)).not.toBeInTheDocument();
		});
	});
});
