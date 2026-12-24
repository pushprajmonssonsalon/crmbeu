import { BiSolidAddToQueue } from 'react-icons/bi'
import { GiCancel } from 'react-icons/gi'
import { postApiData } from '../../utils/services'
import toast from 'react-hot-toast'

const number = (value) => value == null ? '—' : Number(value).toLocaleString('en-IN', { maximumFractionDigits: 6 });
const amount = (value, unit) => value == null ? '—' : `${number(value)}${unit ? ` ${unit}` : ''}`;
const currency = (value) => value == null ? '—' : Number(value).toLocaleString('en-IN', {
  style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2,
});

const MyProductTable = ({data,handleOpen,setIsChanged,isChanged}) => {
  
  const handleDelete=(id)=>{
    const data = {
      id: id
    }
    postApiData(
      "inventory/deleteSalonProducts",
      data,
      (resp)=>{
        toast.success("Successfully deleted!!")
        setIsChanged(value => !value)
      },
      (error)=>{
        toast.error("Something Went Wrong!!")
      }
    )
  }
    return (
        <>
            <div className="table-responsive overflow-x-auto">
            <p className="text-xs text-gray2 mb-3">Received totals include remaining stock and recorded usage. Professional consumption includes stock allocated to pending appointments.</p>
            <table className="w-full mx-auto" style={{ height: "40px" }}>
                  <thead>
                    <tr>
                      <th className='border-0 border-b bg-white border-lightGray font-normal text-gray2 text-sm'>NAME</th>
                      <th className='border-0 border-b bg-white border-lightGray font-normal text-gray2 text-sm'>RECEIVED QTY</th>
                      <th className='border-0 border-b bg-white border-lightGray font-normal text-gray2 text-sm'>TOTAL SIZE (RECEIVED)</th>
                      <th className='border-0 border-b bg-white border-lightGray font-normal text-gray2 text-sm'>CONSUMED</th>
                      <th className='border-0 border-b bg-white border-lightGray font-normal text-gray2 text-sm'>REMAINING</th>
                      <th className='border-0 border-b bg-white border-lightGray font-normal text-gray2 text-sm'>PRICE (REMAINING VALUE)</th>
                      <th className='border-0 border-b bg-white border-lightGray font-normal text-gray2 text-sm'>BRAND</th>
                      <th className='border-0 border-b bg-white border-lightGray font-normal text-gray2 text-sm'>GROUP</th>
                      <th className='border-0 border-b bg-white border-lightGray font-normal text-gray2 text-sm'>ACTION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.map((item, index) => {
                      const product = item.products;
                      const balance = product.inventoryBalance;
                      const professional = product.type === 'Professional';
                      const priceHint = balance?.unitPrice == null ? 'Set a product price in Edit Inventory.'
                        : professional && !balance.packSize ? 'A pack size is needed to value the remaining volume.'
                        : `${currency(balance.unitPrice)} per ${professional ? amount(balance.packSize, balance.sizeUnit) : 'unit'}${balance.priceSource === 'catalogue' ? ' (catalogue price)' : ''}`;
                      return (
                      <tr key={index} >
                      <td className='border-0 border-b bg-white border-lightGray font-normal text-gray2 text-sm'>{item.products.name}</td>
                        <td className='border-0 border-b bg-white border-lightGray font-normal text-ternaryGray text-sm'>{number(balance?.receivedQuantity)}</td>
                        <td className='border-0 border-b bg-white border-lightGray font-normal text-ternaryGray text-sm'>{amount(balance?.receivedSize, balance?.sizeUnit)}</td>
                        <td title={professional ? undefined : "Retail units sold"} className='border-0 border-b bg-white border-lightGray font-normal text-ternaryGray text-sm'>{amount(balance?.consumed, balance?.unit)}</td>
                        <td className='border-0 border-b bg-white border-lightGray font-normal text-ternaryGray text-sm'>{amount(balance?.remaining ?? (professional ? product.totalSize : product.stockQuantity), balance?.unit || (professional ? product.unit || 'ml' : 'units'))}</td>
                        <td className='border-0 border-b bg-white border-lightGray font-normal text-ternaryGray text-sm' title={priceHint}>{currency(balance?.remainingValue)}</td>
                        <td className='border-0 border-b bg-white border-lightGray font-normal text-ternaryGray text-sm'>{item.products.brand}</td>
                        <td className='border-0 border-b bg-white border-lightGray font-normal text-ternaryGray text-sm'>{product.inventorySource || "—"}</td>
                        <td className='border-0 border-b bg-white border-lightGray font-normal text-ternaryGray text-sm'>
                          <div className='flex gap-2 items-center'>
                          <GiCancel className="text-red-600 text-xl cursor-pointer" onClick={()=>handleDelete(item.products._id)}/>
                          <BiSolidAddToQueue className="text-xl font-bold text-gray2 cursor-pointer hover:text-red-600" onClick={()=>handleOpen(item.products._id)}/>
                          </div>
                        </td>
                      </tr>
                    );})}
                  </tbody>
                </table>
            </div>
        </>
      )
}

export default MyProductTable
