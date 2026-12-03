const { prisma } = require('../config/prisma');

async function createContact(contact) {
  await prisma.contact.create({
    data: {
      name: contact.name,
      email: contact.email,
      message: contact.message,
    },
  });
}

async function getContacts({ page = 1, pageSize = 20 } = {}) {
  const total = await prisma.contact.count();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const messages = await prisma.contact.findMany({
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (currentPage - 1) * pageSize,
    take: pageSize,
  });

  return { messages, currentPage, totalPages };
}

async function deleteContact(id) {
  await prisma.contact.delete({ where: { id: Number(id) } });
}

module.exports = {
  getContacts,
  deleteContact,
  createContact,
};
