import { Router } from 'express';
import { authenticate, requirePermission } from '../../middleware/auth';
import { csrfOriginProtection } from '../../middleware/csrf';
import { mediaUploadLimiter } from '../../middleware/rateLimiter';
import {
  listServices,
  getServiceById,
  createService,
  updateService,
  deleteService,
} from './adminService.controller';
import {
  listIndustries,
  getIndustryById,
  createIndustry,
  updateIndustry,
  deleteIndustry,
} from './adminIndustry.controller';
import {
  listCaseStudies,
  getCaseStudyById,
  createCaseStudy,
  updateCaseStudy,
  deleteCaseStudy,
} from './adminCaseStudy.controller';
import {
  listBlogs,
  getBlogById,
  createBlog,
  updateBlog,
  deleteBlog,
} from './adminBlog.controller';
import {
  listCategories,
  getCategoryById,
  createCategory,
  updateCategory,
  deleteCategory,
} from './adminCategory.controller';
import {
  listLeads,
  getLeadById,
  updateLead,
  addLeadNote,
  archiveLead,
  listAssignableLeadUsers,
  deleteLead,
} from './adminLead.controller';
import {
  listClients,
  getClientById,
  createClient,
  updateClient,
  updateClientApproval,
  deleteClient,
} from './adminClient.controller';
import {
  listMediaMentions,
  getMediaMentionById,
  createMediaMention,
  updateMediaMention,
  deleteMediaMention,
} from './adminMediaMention.controller';
import {
  listAwards,
  getAwardById,
  createAward,
  updateAward,
  deleteAward,
} from './adminAward.controller';
import {
  listTeamMembers,
  getTeamMemberById,
  createTeamMember,
  updateTeamMember,
  deleteTeamMember,
} from './adminTeam.controller';
import {
  listCareers,
  getCareerById,
  createCareer,
  updateCareer,
  deleteCareer,
} from './adminCareer.controller';
import {
  listCareerApplications,
  getCareerApplicationById,
  updateCareerApplicationStatus,
  addCareerApplicationNote,
  archiveCareerApplication,
  downloadCareerApplicationResume,
  deleteCareerApplication,
} from './adminApplication.controller';
import {
  listMediaAssets,
  getMediaAssetById,
  getMediaAssetUsage,
  parseMediaUploadMultipart,
  uploadMediaAsset,
  updateMediaAsset,
  recoverStaleUploadAsset,
  deleteMediaAsset,
  retryDeleteMediaAsset,
} from './adminMediaAssets.controller';
import {
  listGalleryItems,
  getGalleryItemById,
  createGalleryItem,
  updateGalleryItem,
  deleteGalleryItem,
} from './adminGallery.controller';
import {
  listNews,
  getNewsById,
  createNews,
  updateNews,
  deleteNews,
} from './adminNews.controller';
import { getAdminSettings, updateAdminSettings } from './adminSettings.controller';
import {
  listAdminOffices,
  getAdminOfficeById,
  createAdminOffice,
  updateAdminOffice,
  deleteAdminOffice,
} from './adminOffice.controller';
import { getDashboardOverview } from './adminDashboard.controller';
import {
  listAdminUsers,
  getAdminUserById,
  updateAdminUser,
} from './adminUser.controller';

const router = Router();

// Enforce non-cacheable responses for all administrative CMS endpoints
router.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store');
  next();
});

// All admin CMS routes require active session authentication
router.use(authenticate);

// Enforce trusted origin verification on all authenticated admin mutations
router.use(csrfOriginProtection);

// 0. Role-Aware Operational Dashboard Overview (Phase 2G)
router.get('/dashboard', getDashboardOverview);

// 1. Services CMS
router.get('/services', requirePermission('content:view'), listServices);
router.get('/services/:id', requirePermission('content:view'), getServiceById);
router.post('/services', requirePermission('content:edit'), createService);
router.patch('/services/:id', requirePermission('content:edit'), updateService);
router.delete('/services/:id', requirePermission('content:publish'), deleteService);

// 2. Industries CMS
router.get('/industries', requirePermission('content:view'), listIndustries);
router.get('/industries/:id', requirePermission('content:view'), getIndustryById);
router.post('/industries', requirePermission('content:edit'), createIndustry);
router.patch('/industries/:id', requirePermission('content:edit'), updateIndustry);
router.delete('/industries/:id', requirePermission('content:publish'), deleteIndustry);

// 3. Case Studies CMS
router.get('/case-studies', requirePermission('content:view'), listCaseStudies);
router.get('/case-studies/:id', requirePermission('content:view'), getCaseStudyById);
router.post('/case-studies', requirePermission('content:edit'), createCaseStudy);
router.patch('/case-studies/:id', requirePermission('content:edit'), updateCaseStudy);
router.delete('/case-studies/:id', requirePermission('content:publish'), deleteCaseStudy);

// 4. Articles & Insights CMS
router.get('/blogs', requirePermission('content:view'), listBlogs);
router.get('/blogs/:id', requirePermission('content:view'), getBlogById);
router.post('/blogs', requirePermission('content:edit'), createBlog);
router.patch('/blogs/:id', requirePermission('content:edit'), updateBlog);
router.delete('/blogs/:id', requirePermission('content:publish'), deleteBlog);

// 5. Blog Categories CMS
router.get('/categories', requirePermission('content:view'), listCategories);
router.get('/categories/:id', requirePermission('content:view'), getCategoryById);
router.post('/categories', requirePermission('content:edit'), createCategory);
router.patch('/categories/:id', requirePermission('content:edit'), updateCategory);
router.delete('/categories/:id', requirePermission('content:publish'), deleteCategory);

// 6. Leads & Inquiries Management (Phase 7 + Phase 2G Assignment & Archival)
router.get('/leads', requirePermission('leads:view'), listLeads);
router.get('/leads/assignees', requirePermission('leads:manage'), listAssignableLeadUsers);
router.get('/leads/:id', requirePermission('leads:view'), getLeadById);
router.patch('/leads/:id', requirePermission('leads:manage'), updateLead);
router.patch('/leads/:id/archive', requirePermission('leads:manage'), archiveLead);
router.post('/leads/:id/notes', requirePermission('leads:manage'), addLeadNote);
router.delete('/leads/:id', requirePermission('leads:delete'), deleteLead);

// 7. Clients Roster CMS (Phase 8)
router.get('/clients', requirePermission('content:view'), listClients);
router.get('/clients/:id', requirePermission('content:view'), getClientById);
router.post('/clients', requirePermission('content:edit'), createClient);
router.patch('/clients/:id', requirePermission('content:edit'), updateClient);
router.patch('/clients/:id/approval', requirePermission('content:publish'), updateClientApproval);
router.delete('/clients/:id', requirePermission('content:publish'), deleteClient);

// 8. Media Mentions & Press CMS (Phase 8)
router.get('/media', requirePermission('content:view'), listMediaMentions);
router.get('/media/:id', requirePermission('content:view'), getMediaMentionById);
router.post('/media', requirePermission('content:edit'), createMediaMention);
router.patch('/media/:id', requirePermission('content:edit'), updateMediaMention);
router.delete('/media/:id', requirePermission('content:publish'), deleteMediaMention);

// 9. Awards & Recognition CMS (Phase 8)
router.get('/awards', requirePermission('content:view'), listAwards);
router.get('/awards/:id', requirePermission('content:view'), getAwardById);
router.post('/awards', requirePermission('content:edit'), createAward);
router.patch('/awards/:id', requirePermission('content:edit'), updateAward);
router.delete('/awards/:id', requirePermission('content:publish'), deleteAward);

// 10. Team & Leadership CMS (Phase 8)
router.get('/team', requirePermission('content:view'), listTeamMembers);
router.get('/team/:id', requirePermission('content:view'), getTeamMemberById);
router.post('/team', requirePermission('content:edit'), createTeamMember);
router.patch('/team/:id', requirePermission('content:edit'), updateTeamMember);
router.delete('/team/:id', requirePermission('content:publish'), deleteTeamMember);

// 11. Careers CMS (Phase 8)
router.get('/careers', requirePermission('careers:view'), listCareers);
router.get('/careers/:id', requirePermission('careers:view'), getCareerById);
router.post('/careers', requirePermission('careers:manage'), createCareer);
router.patch('/careers/:id', requirePermission('careers:manage'), updateCareer);
router.delete('/careers/:id', requirePermission('careers:manage'), deleteCareer);

// 11B. Career Applications & Recruitment Workflow (Phase 2D)
router.get('/career-applications', requirePermission('applications:view'), listCareerApplications);
router.get('/career-applications/:id', requirePermission('applications:view'), getCareerApplicationById);
router.patch(
  '/career-applications/:id/status',
  requirePermission('applications:manage'),
  updateCareerApplicationStatus
);
router.post(
  '/career-applications/:id/notes',
  requirePermission('applications:manage'),
  addCareerApplicationNote
);
router.patch(
  '/career-applications/:id/archive',
  requirePermission('applications:archive'),
  archiveCareerApplication
);
router.get(
  '/career-applications/:id/resume',
  requirePermission('applications:download'),
  downloadCareerApplicationResume
);
router.delete(
  '/career-applications/:id',
  requirePermission('applications:delete'),
  deleteCareerApplication
);

// 12. Gallery CMS (Phase 8 Public Editorial Gallery)
router.get('/gallery', requirePermission('content:view'), listGalleryItems);
router.get('/gallery/:id', requirePermission('content:view'), getGalleryItemById);
router.post('/gallery', requirePermission('content:edit'), createGalleryItem);
router.patch('/gallery/:id', requirePermission('content:edit'), updateGalleryItem);
router.delete('/gallery/:id', requirePermission('content:publish'), deleteGalleryItem);

// 13. Reusable Public Media Assets Library (Phase 2F Cloudinary)
router.get('/media-assets', requirePermission('media:view'), listMediaAssets);
router.get('/media-assets/:id', requirePermission('media:view'), getMediaAssetById);
router.get('/media-assets/:id/usage', requirePermission('media:view'), getMediaAssetUsage);
router.post(
  '/media-assets/upload',
  requirePermission('media:upload'),
  mediaUploadLimiter,
  parseMediaUploadMultipart,
  uploadMediaAsset
);
router.patch('/media-assets/:id', requirePermission('media:manage'), updateMediaAsset);
router.post(
  '/media-assets/:id/recover-upload',
  requirePermission('media:manage'),
  recoverStaleUploadAsset
);
router.delete('/media-assets/:id', requirePermission('media:delete'), deleteMediaAsset);
router.post(
  '/media-assets/:id/retry-delete',
  requirePermission('media:delete'),
  retryDeleteMediaAsset
);

// 14. Company News & Announcements CMS (Phase 2G)
router.get('/news', requirePermission('news:view'), listNews);
router.get('/news/:id', requirePermission('news:view'), getNewsById);
router.post('/news', requirePermission('news:manage'), createNews);
router.patch('/news/:id', requirePermission('news:manage'), updateNews);
router.delete('/news/:id', requirePermission('news:publish'), deleteNews);

// 15. Global Website Settings Singleton (Phase 2G — SUPER_ADMIN only)
router.get('/settings', requirePermission('settings:view'), getAdminSettings);
router.patch('/settings', requirePermission('settings:manage'), updateAdminSettings);

// 16. Office Locations CMS (Phase 2G — SUPER_ADMIN only)
router.get('/offices', requirePermission('offices:view'), listAdminOffices);
router.get('/offices/:id', requirePermission('offices:view'), getAdminOfficeById);
router.post('/offices', requirePermission('offices:manage'), createAdminOffice);
router.patch('/offices/:id', requirePermission('offices:manage'), updateAdminOffice);
router.delete('/offices/:id', requirePermission('offices:manage'), deleteAdminOffice);

// 17. Admin User Governance Directory (Phase 2G — SUPER_ADMIN only)
router.get('/users', requirePermission('users:view'), listAdminUsers);
router.get('/users/:id', requirePermission('users:view'), getAdminUserById);
router.patch('/users/:id', requirePermission('users:manage'), updateAdminUser);

export const adminRoutes = router;

