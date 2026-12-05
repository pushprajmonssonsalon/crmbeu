import { useState } from 'react';
import Tabs from '../../components/tabs/Tabs';
import Report from './Report';
import InvoiceWise from '../../components/invoicewise';
import Categorywise from '../../components/categorywise/Categorywise';
import Revenue from '../../components/revenue';
import WeeklyReport from '../weeklyReport';
import Employee from './Employee';
import EmployeeReport from './EmployeeReport';
import InventoryReport from '../inventoryReport/InventoryReport';

const AllReport = () => {
    const [activeTab, setActiveTab] = useState(0);
     
     
    const handleTabChange = (id) => {
      setActiveTab(id)
      
      
    }
    const tabs=[
      {
      
        name:'Report',
        component:<Report />
      },
      {
        name: 'Inventory Report',
        component: <InventoryReport />
      },
      {
      
        name:'Employee Report',
        component:<EmployeeReport />
  
      },
      {
      
        name:'Invoice Wise Report',
        component:<InvoiceWise />
  
      },
      {
      
        name:'Category Wise Report',
        component:<Categorywise />
  
      },
      {
      
        name:'Revenue',
        component:<Revenue />
  
      },
      {
      
        name:'Weekly Report',
        component:<WeeklyReport />
  
      },
      {
      
        name:'Employee Overview',
        component:<Employee />
  
      },
    
      
    ]
  
  
    return (
      <>
        <div>
        <Tabs tabs={tabs} activeTab={activeTab}  handleTabChange={handleTabChange}/>
        </div>
      </>
    )
}

export default AllReport
