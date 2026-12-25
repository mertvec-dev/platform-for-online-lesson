"""Роуты для управление участниками"""

import logging

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from .....models import Course
from ....core import ApiResponse, db
from ..dependencies import (
    ensure_can_remove_course_members_by_slug,
    ensure_can_view_course_members_by_slug,
)
from .schemas import (
    CourseMembershipListItem,
    RemoveMembers,
)
from .service import memberships_service

membership_router = APIRouter(tags=["courses-memberships"])

logger = logging.getLogger(__name__)


@membership_router.get(
    "/{slug}/members",
    summary="Список участников",
    response_model=ApiResponse[list[CourseMembershipListItem]],
)
async def get_members(
    course: Course = Depends(ensure_can_view_course_members_by_slug),
    session: AsyncSession = Depends(db.get_session),
):
    logger.info("GET /courses/%s/members — запрос списка участников", course.slug)
    members = await memberships_service.list_members(course.id, session)

    return ApiResponse.ok(
        data=members,
        message="Список участников",
        status_code=status.HTTP_200_OK,
    )


@membership_router.delete(
    "/{slug}/members",
    summary="Исключить участников",
    response_model=ApiResponse[None],
)
async def remove_members(
    body: RemoveMembers,
    course: Course = Depends(ensure_can_remove_course_members_by_slug),
    session: AsyncSession = Depends(db.get_session),
):
    logger.info("DELETE /courses/%s/members — исключение участников", course.slug)
    if course.created_by_user_id in body.user_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Нельзя исключить создателя курса",
        )
    await memberships_service.remove_members(course.id, body.user_ids, session)

    return ApiResponse.ok(
        data=None,
        message="Участники исключены.",
        status_code=status.HTTP_200_OK,
    )
