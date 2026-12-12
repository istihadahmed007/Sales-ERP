import { Injectable, NotFoundException } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import {
  formatMoneyWithCurrency,
  todayISOInTimezone,
} from '../../common/utils/normalization.util';
import { deriveInvoiceStatus } from '../erp/erp-math';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class PdfService {
  constructor(private readonly prisma: PrismaService) {}

  async generateQuotePdf(
    companyId: string,
    quoteId: string,
  ): Promise<{ filename: string; buffer: Buffer }> {
    const quote = await this.prisma.quote.findFirst({
      where: { id: quoteId, companyId },
      include: {
        company: true,
        customer: true,
        lineItems: { orderBy: { sortOrder: 'asc' } },
      },
    });
    if (!quote) {
      throw new NotFoundException('Quote not found.');
    }

    const currency = quote.company.baseCurrency || 'USD';
    const buffer = await this.renderDocumentPdf({
      title: 'QUOTATION',
      documentNumber: quote.quoteNumber,
      status: quote.status,
      company: quote.company,
      customer: quote.customer,
      metaRows: [
        ['Issue Date', quote.issueDate],
        ['Valid Until', quote.expiryDate],
        ['Prepared By', quote.owner || 'Sales Team'],
      ],
      lineItems: quote.lineItems.map((li) => ({
        sku: li.sku,
        name: li.productName,
        unit: li.unit,
        quantity: li.quantity,
        unitPrice: Number(li.unitPrice),
        lineTotal: Number(li.lineTotal),
      })),
      subtotal: Number(quote.subtotal),
      discountAmount: Number(quote.discountAmount),
      taxAmount: Number(quote.taxAmount),
      total: Number(quote.total),
      notes: quote.notes,
      currency,
    });

    return {
      filename: `${quote.quoteNumber}.pdf`,
      buffer,
    };
  }

  async generateInvoicePdf(
    companyId: string,
    invoiceId: string,
  ): Promise<{ filename: string; buffer: Buffer }> {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id: invoiceId, companyId },
      include: {
        company: true,
        customer: true,
        lineItems: { orderBy: { sortOrder: 'asc' } },
        payments: { orderBy: { date: 'asc' } },
      },
    });
    if (!invoice) {
      throw new NotFoundException('Invoice not found.');
    }

    const currency = invoice.company.baseCurrency || 'USD';
    const today = todayISOInTimezone(invoice.company.timezone || 'UTC');
    const derivedStatus = deriveInvoiceStatus(
      {
        status: invoice.status,
        dueDate: invoice.dueDate,
        total: Number(invoice.total),
        amountPaid: Number(invoice.amountPaid),
        balanceDue: Number(invoice.balanceDue),
      },
      today,
    );
    const buffer = await this.renderDocumentPdf({
      title: 'INVOICE',
      documentNumber: invoice.invoiceNumber,
      status: derivedStatus,
      company: invoice.company,
      customer: invoice.customer,
      metaRows: [
        ['Order Reference', invoice.orderNumber],
        ['Issue Date', invoice.issueDate],
        ['Due Date', invoice.dueDate],
        ['Payment Terms', invoice.customer.paymentTerms],
      ],
      lineItems: invoice.lineItems.map((li) => ({
        sku: li.sku,
        name: li.productName,
        unit: li.unit,
        quantity: li.quantity,
        unitPrice: Number(li.unitPrice),
        lineTotal: Number(li.lineTotal),
      })),
      subtotal: Number(invoice.subtotal),
      discountAmount: Number(invoice.discountAmount),
      taxAmount: Number(invoice.taxAmount),
      total: Number(invoice.total),
      amountPaid: Number(invoice.amountPaid),
      balanceDue: Number(invoice.balanceDue),
      payments: invoice.payments.map((p) => ({
        date: p.date,
        method: p.method,
        reference: p.reference,
        amount: Number(p.amount),
      })),
      notes: invoice.notes,
      currency,
    });

    return {
      filename: `${invoice.invoiceNumber}.pdf`,
      buffer,
    };
  }

  private renderDocumentPdf(input: {
    title: string;
    documentNumber: string;
    status: string;
    company: {
      name: string;
      address: string | null;
      phone: string | null;
      email: string | null;
      taxId: string | null;
    };
    customer: {
      name: string;
      companyName: string;
      email: string;
      phone: string;
      billingAddress: string;
      shippingAddress: string;
    };
    metaRows: Array<[string, string]>;
    lineItems: Array<{
      sku: string;
      name: string;
      unit: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
    }>;
    subtotal: number;
    discountAmount: number;
    taxAmount: number;
    total: number;
    amountPaid?: number;
    balanceDue?: number;
    payments?: Array<{
      date: string;
      method: string;
      reference: string;
      amount: number;
    }>;
    notes: string;
    currency: string;
  }): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 48 });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      // Header
      doc
        .fontSize(18)
        .fillColor('#17162e')
        .text(input.company.name, 48, 48);
      doc.fontSize(9).fillColor('#52536b');
      if (input.company.address) doc.text(input.company.address);
      const contactLine = [input.company.email, input.company.phone]
        .filter(Boolean)
        .join('  •  ');
      if (contactLine) doc.text(contactLine);
      if (input.company.taxId) doc.text(`Tax ID: ${input.company.taxId}`);

      const leftHeaderBottom = doc.y;

      doc
        .fontSize(20)
        .fillColor('#6360ea')
        .text(input.title, 340, 48, { align: 'right' });
      doc
        .fontSize(11)
        .fillColor('#17162e')
        .text(input.documentNumber, 340, 74, { align: 'right' });
      doc
        .fontSize(9)
        .fillColor('#52536b')
        .text(`Status: ${input.status}`, 340, 90, { align: 'right' });

      const dividerY = Math.max(leftHeaderBottom + 12, 128);
      doc.moveTo(48, dividerY).lineTo(547, dividerY).strokeColor('#e5e4f3').stroke();

      // Bill To & Document Metadata
      let y = dividerY + 16;
      doc
        .fontSize(9)
        .fillColor('#64657e')
        .text('BILL TO', 48, y);
      doc
        .fontSize(11)
        .fillColor('#17162e')
        .text(input.customer.companyName || input.customer.name, 48, y + 14);
      doc.fontSize(9).fillColor('#52536b');
      if (input.customer.companyName && input.customer.name) {
        doc.text(`Attn: ${input.customer.name}`);
      }
      if (input.customer.billingAddress) doc.text(input.customer.billingAddress);
      if (input.customer.email) doc.text(input.customer.email);
      if (input.customer.phone) doc.text(input.customer.phone);

      let metaY = y;
      for (const [label, val] of input.metaRows) {
        doc
          .fontSize(9)
          .fillColor('#64657e')
          .text(label, 330, metaY, { width: 100 });
        doc
          .fontSize(9)
          .fillColor('#17162e')
          .text(val || '—', 430, metaY, { width: 117, align: 'right' });
        metaY += 16;
      }

      y = Math.max(doc.y + 18, metaY + 18, 235);

      // Line Items Table Header
      doc.rect(48, y, 499, 22).fill('#f6f6fe');
      doc
        .fontSize(8.5)
        .fillColor('#17162e')
        .text('SKU', 54, y + 7, { width: 70 })
        .text('DESCRIPTION', 128, y + 7, { width: 185 })
        .text('QTY', 318, y + 7, { width: 45, align: 'right' })
        .text('UNIT PRICE', 370, y + 7, { width: 80, align: 'right' })
        .text('LINE TOTAL', 455, y + 7, { width: 84, align: 'right' });
      y += 28;

      for (const item of input.lineItems) {
        if (y > 700) {
          doc.addPage();
          y = 48;
        }
        doc
          .fontSize(9)
          .fillColor('#52536b')
          .text(item.sku, 54, y, { width: 70 })
          .fillColor('#17162e')
          .text(`${item.name} (${item.unit})`, 128, y, { width: 185 })
          .text(String(item.quantity), 318, y, { width: 45, align: 'right' })
          .text(formatMoneyWithCurrency(item.unitPrice, input.currency), 370, y, {
            width: 80,
            align: 'right',
          })
          .text(formatMoneyWithCurrency(item.lineTotal, input.currency), 455, y, {
            width: 84,
            align: 'right',
          });
        y = Math.max(doc.y + 6, y + 20);
        doc
          .moveTo(48, y)
          .lineTo(547, y)
          .strokeColor('#f1f1f9')
          .stroke();
        y += 6;
      }

      const ensureSpace = (needed: number) => {
        if (y + needed > 760) {
          doc.addPage();
          y = 48;
        }
      };

      y += 10;
      ensureSpace(110);
      const drawTotalRow = (label: string, amount: number, bold = false) => {
        ensureSpace(22);
        doc
          .fontSize(bold ? 10.5 : 9)
          .fillColor(bold ? '#17162e' : '#52536b')
          .text(label, 340, y, { width: 110, align: 'right' })
          .fillColor('#17162e')
          .text(formatMoneyWithCurrency(amount, input.currency), 455, y, {
            width: 84,
            align: 'right',
          });
        y += bold ? 18 : 15;
      };

      drawTotalRow('Subtotal', input.subtotal);
      if (input.discountAmount > 0) {
        drawTotalRow('Discount', -input.discountAmount);
      }
      drawTotalRow('Tax', input.taxAmount);
      drawTotalRow('Total', input.total, true);

      if (input.amountPaid !== undefined && input.balanceDue !== undefined) {
        drawTotalRow('Amount Paid', input.amountPaid);
        drawTotalRow('Balance Due', input.balanceDue, true);
      }

      if (input.payments && input.payments.length > 0) {
        y += 10;
        ensureSpace(36);
        doc.fontSize(9.5).fillColor('#17162e').text('Recorded Payments', 48, y);
        y += 14;
        for (const p of input.payments) {
          ensureSpace(18);
          doc
            .fontSize(8.5)
            .fillColor('#52536b')
            .text(
              `${p.date}  •  ${p.method}${p.reference ? ` (${p.reference})` : ''}  —  ${formatMoneyWithCurrency(p.amount, input.currency)}`,
              48,
              y,
            );
          y += 14;
        }
      }

      if (input.notes) {
        y += 12;
        ensureSpace(48);
        doc.fontSize(9).fillColor('#64657e').text('Notes', 48, y);
        doc.fontSize(9).fillColor('#17162e').text(input.notes, 48, y + 13, {
          width: 499,
        });
      }

      doc.end();
    });
  }
}
