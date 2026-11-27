import { Request, Response, NextFunction } from 'express';
import { Service } from '../../models/Service';
import { Industry } from '../../models/Industry';
import { CaseStudy } from '../../models/CaseStudy';
import { Blog } from '../../models/Blog';
import { News } from '../../models/News';
import { Client } from '../../models/Client';
import { TeamMember } from '../../models/TeamMember';
import { Award } from '../../models/Award';
import { Office } from '../../models/Office';
import { Lead } from '../../models/Lead';
import { Career } from '../../models/Career';
import { CareerApplication } from '../../models/CareerApplication';
import { MediaAsset } from '../../models/MediaAsset';
import { User } from '../../models/User';
import { hasPermission } from '../auth/permissions';
import { sendSuccess } from '../../utils/apiResponse';

interface DashboardRecentItem {
  module: string;
  id: string;
  title: string;
  status: string;
  updatedAt: string;
  href: string;
}

async function safeCount(promise: Promise<number>): Promise<number | null> {
  try {
    return await promise;
  } catch {
    return null;
  }
}

export async function getDashboardOverview(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const role = req.user!.role;
    const metrics: Record<string, unknown> = {};
    const recentUpdates: DashboardRecentItem[] = [];
    const tasks: Array<Promise<void>> = [];

    if (hasPermission(role, 'content:view')) {
      tasks.push(
        (async () => {
          const [
            servicesTotal,
            servicesPublished,
            industriesTotal,
            industriesPublished,
            caseStudiesTotal,
            caseStudiesPublished,
            blogsPublished,
            blogsDraft,
            clientsTotal,
            teamTotal,
            awardsTotal,
            recentBlogs,
            recentServices,
          ] = await Promise.all([
            safeCount(Service.countDocuments()),
            safeCount(Service.countDocuments({ status: 'published' })),
            safeCount(Industry.countDocuments()),
            safeCount(Industry.countDocuments({ status: 'published' })),
            safeCount(CaseStudy.countDocuments()),
            safeCount(CaseStudy.countDocuments({ status: 'published' })),
            safeCount(Blog.countDocuments({ status: 'published' })),
            safeCount(Blog.countDocuments({ status: 'draft' })),
            safeCount(Client.countDocuments()),
            safeCount(TeamMember.countDocuments()),
            safeCount(Award.countDocuments()),
            Blog.find()
              .sort({ updatedAt: -1 })
              .limit(3)
              .select('_id title status updatedAt')
              .lean()
              .catch(() => []),
            Service.find()
              .sort({ updatedAt: -1 })
              .limit(2)
              .select('_id name status updatedAt')
              .lean()
              .catch(() => []),
          ]);

          metrics.content = {
            services: {
              total: servicesTotal,
              published: servicesPublished,
              unavailable: servicesTotal === null || servicesPublished === null,
            },
            industries: {
              total: industriesTotal,
              published: industriesPublished,
              unavailable: industriesTotal === null || industriesPublished === null,
            },
            caseStudies: {
              total: caseStudiesTotal,
              published: caseStudiesPublished,
              unavailable: caseStudiesTotal === null || caseStudiesPublished === null,
            },
            insights: {
              published: blogsPublished,
              draft: blogsDraft,
              unavailable: blogsPublished === null || blogsDraft === null,
            },
            clients: { total: clientsTotal, unavailable: clientsTotal === null },
            team: { total: teamTotal, unavailable: teamTotal === null },
            awards: { total: awardsTotal, unavailable: awardsTotal === null },
          };

          for (const b of recentBlogs) {
            if (b?._id && b.updatedAt) {
              recentUpdates.push({
                module: 'Insights',
                id: String(b._id),
                title: b.title,
                status: b.status,
                updatedAt: new Date(b.updatedAt).toISOString(),
                href: `/admin/insights/${String(b._id)}/edit`,
              });
            }
          }
          for (const s of recentServices) {
            if (s?._id && s.updatedAt) {
              recentUpdates.push({
                module: 'Services',
                id: String(s._id),
                title: s.name,
                status: s.status,
                updatedAt: new Date(s.updatedAt).toISOString(),
                href: `/admin/services/${String(s._id)}/edit`,
              });
            }
          }
        })()
      );
    }

    if (hasPermission(role, 'news:view')) {
      tasks.push(
        (async () => {
          const [total, published, draft, recentNews] = await Promise.all([
            safeCount(News.countDocuments()),
            safeCount(News.countDocuments({ status: 'published' })),
            safeCount(News.countDocuments({ status: 'draft' })),
            News.find()
              .sort({ updatedAt: -1 })
              .limit(3)
              .select('_id title status updatedAt')
              .lean()
              .catch(() => []),
          ]);

          metrics.news = {
            total,
            published,
            draft,
            unavailable: total === null || published === null || draft === null,
          };

          for (const item of recentNews) {
            if (item?._id && item.updatedAt) {
              recentUpdates.push({
                module: 'News',
                id: String(item._id),
                title: item.title,
                status: item.status,
                updatedAt: new Date(item.updatedAt).toISOString(),
                href: `/admin/news/${String(item._id)}/edit`,
              });
            }
          }
        })()
      );
    }

    if (hasPermission(role, 'media:view')) {
      tasks.push(
        (async () => {
          const [active, attentionNeeded] = await Promise.all([
            safeCount(MediaAsset.countDocuments({ lifecycleStatus: 'active' })),
            safeCount(
              MediaAsset.countDocuments({
                lifecycleStatus: { $in: ['upload_failed', 'pending_deletion', 'deletion_failed'] },
              })
            ),
          ]);
          metrics.mediaLibrary = {
            active,
            attentionNeeded,
            unavailable: active === null || attentionNeeded === null,
          };
        })()
      );
    }

    if (hasPermission(role, 'offices:view')) {
      tasks.push(
        (async () => {
          const [total, published] = await Promise.all([
            safeCount(Office.countDocuments()),
            safeCount(Office.countDocuments({ status: 'published' })),
          ]);
          metrics.offices = {
            total,
            published,
            unavailable: total === null || published === null,
          };
        })()
      );
    }

    if (hasPermission(role, 'leads:view')) {
      tasks.push(
        (async () => {
          const [activeTotal, newCount, urgentOpen, archivedTotal] = await Promise.all([
            safeCount(Lead.countDocuments({ isArchived: { $ne: true } })),
            safeCount(Lead.countDocuments({ status: 'NEW', isArchived: { $ne: true } })),
            safeCount(
              Lead.countDocuments({
                priority: 'URGENT',
                status: { $nin: ['WON', 'LOST', 'CLOSED'] },
                isArchived: { $ne: true },
              })
            ),
            safeCount(Lead.countDocuments({ isArchived: true })),
          ]);
          metrics.leads = {
            activeTotal,
            newCount,
            urgentOpen,
            archivedTotal,
            unavailable:
              activeTotal === null ||
              newCount === null ||
              urgentOpen === null ||
              archivedTotal === null,
          };
        })()
      );
    }

    if (hasPermission(role, 'careers:view')) {
      tasks.push(
        (async () => {
          const [total, published] = await Promise.all([
            safeCount(Career.countDocuments()),
            safeCount(Career.countDocuments({ status: 'published', active: true })),
          ]);
          metrics.careers = {
            total,
            published,
            unavailable: total === null || published === null,
          };
        })()
      );
    }

    if (hasPermission(role, 'applications:view')) {
      tasks.push(
        (async () => {
          const [activeTotal, receivedCount, archivedTotal] = await Promise.all([
            safeCount(CareerApplication.countDocuments({ isArchived: { $ne: true } })),
            safeCount(
              CareerApplication.countDocuments({
                status: 'RECEIVED',
                isArchived: { $ne: true },
              })
            ),
            safeCount(CareerApplication.countDocuments({ isArchived: true })),
          ]);
          metrics.applications = {
            activeTotal,
            receivedCount,
            archivedTotal,
            unavailable: activeTotal === null || receivedCount === null || archivedTotal === null,
          };
        })()
      );
    }

    if (hasPermission(role, 'users:view')) {
      tasks.push(
        (async () => {
          const [total, active] = await Promise.all([
            safeCount(User.countDocuments()),
            safeCount(User.countDocuments({ active: true })),
          ]);
          metrics.users = {
            total,
            active,
            unavailable: total === null || active === null,
          };
        })()
      );
    }

    await Promise.all(tasks);

    recentUpdates.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

    sendSuccess(
      res,
      {
        role,
        metrics,
        recentUpdates: recentUpdates.slice(0, 6),
      },
      'Dashboard overview retrieved successfully'
    );
  } catch (error) {
    next(error);
  }
}
